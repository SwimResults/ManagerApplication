import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, interval, Subject, Subscription} from 'rxjs';
import {ElectronService} from './electron.service';
import {SerialParity} from './serial-com.service';
import {
    isOsm6Lane,
    OSM6_MAX_EVENT,
    OSM6_MAX_HEAT,
    OSM6_MAX_LAP,
    osm6BlankPart2,
    Osm6Header,
    osm6Heartbeat,
    osm6LaneTime,
    osm6Notation,
    osm6Part1,
    osm6StartTimeOfDay
} from '../function/osm6-encoder.functions';

export interface OmegaOutputSettings {
    portPath: string;
    baudRate: number;
    dataBits: 5 | 6 | 7 | 8;
    stopBits: 1 | 2;
    parity: SerialParity;
}

export interface OmegaOutputStatus {
    isOpen: boolean;
    portPath: string | null;
    error: string | null;
}

/** The heat the OSM6 frames describe. */
export interface OmegaOutputHeat {
    event: number;
    heat: number;
    distance: number;
    /** Metres per lap. The receiver turns the lap number back into metres with its own lap interval. */
    lapLength: number;
    lanes: number[];
}

export interface OmegaOutputActivity {
    time: Date;
    action: 'READY' | 'START' | 'time' | 'STOP';
    description: string;
    ok: boolean;
    /** Sent bytes in log notation, or the error. */
    response: string;
}

export const DEFAULT_OMEGA_OUTPUT_SETTINGS: OmegaOutputSettings = {
    portPath: '',
    baudRate: 9600,
    dataBits: 8,
    stopBits: 1,
    parity: 'none'
};

// The receiver treats 20 s without data as disconnected; real devices send heartbeats constantly.
const HEARTBEAT_MS = 1000;

/**
 * Sends manual timing as OMEGA OSM6 frames on a serial port (null-modem cable to another computer).
 * The port is separate from the OMEGA input port. Every method is a no-op while the port is closed.
 * Frame order mirrors the real capture: Ready → Start → split/finish times → Official end.
 */
@Injectable({
    providedIn: 'root'
})
export class OmegaOutputService {
    private electronService = inject(ElectronService);
    private ngZone = inject(NgZone);

    private statusSubject = new BehaviorSubject<OmegaOutputStatus>({isOpen: false, portPath: null, error: null});
    status = this.statusSubject.asObservable();

    private settingsSubject = new BehaviorSubject<OmegaOutputSettings>({...DEFAULT_OMEGA_OUTPUT_SETTINGS});
    settings = this.settingsSubject.asObservable();

    private activitySubject = new Subject<OmegaOutputActivity>();
    activity = this.activitySubject.asObservable();

    private heartbeatSubscription?: Subscription;
    /** Last heat announced with Ready or Start; re-announced when the port opens. */
    private heat: OmegaOutputHeat | null = null;
    private running = false;
    /** Times received per lap, for the rank field. */
    private arrivals = new Map<number, number>();

    constructor() {
        const ipc = this.ipc;
        if (!ipc) return;

        ipc.on('serial-out:status', (_event: unknown, status: Partial<OmegaOutputStatus>) => {
            this.ngZone.run(() => this.applyStatus(status));
        });
        ipc.on('omega-output:settings-changed', (_event: unknown, settings: OmegaOutputSettings) => {
            this.ngZone.run(() => this.settingsSubject.next({...DEFAULT_OMEGA_OUTPUT_SETTINGS, ...settings}));
        });
        ipc.invoke('serial-out:get-status').then((status: OmegaOutputStatus) => this.ngZone.run(() => this.applyStatus(status)));
        ipc.invoke('omega-output:get-settings').then((settings: OmegaOutputSettings | null) => this.ngZone.run(() => {
            this.settingsSubject.next({...DEFAULT_OMEGA_OUTPUT_SETTINGS, ...(settings ?? {})});
        }));
    }

    get available(): boolean {
        return !!this.ipc;
    }

    get isOpen(): boolean {
        return this.statusSubject.value.isOpen;
    }

    get settingsValue(): OmegaOutputSettings {
        return this.settingsSubject.value;
    }

    async saveSettings(settings: Partial<OmegaOutputSettings>) {
        const next = {...this.settingsSubject.value, ...settings};
        this.settingsSubject.next(next);
        await this.ipc?.invoke('omega-output:set-settings', next);
    }

    async open(): Promise<{success: boolean, error?: string}> {
        const ipc = this.ipc;
        if (!ipc) return {success: false, error: 'Electron IPC is not available.'};

        const s = this.settingsSubject.value;
        const result = await ipc.invoke('serial-out:open', {
            path: s.portPath, baudRate: Number(s.baudRate), dataBits: s.dataBits, stopBits: s.stopBits, parity: s.parity
        });
        if (result?.success) {
            // the status event from main may arrive after this reply
            this.applyStatus({isOpen: true, portPath: s.portPath, error: null});
            // tell the receiver which heat is up, unless one is running already
            if (this.heat && !this.running) this.ready(this.heat);
        }
        return result ?? {success: false, error: 'Unexpected IPC response.'};
    }

    async close() {
        await this.ipc?.invoke('serial-out:close');
    }

    /** A heat was selected: Ready header with its event/heat. The receiver finishes its previous heat on this. */
    ready(heat: OmegaOutputHeat) {
        this.heat = {...heat, lanes: [...heat.lanes]};
        this.running = false;
        this.send('READY', `E${heat.event} H${heat.heat}`, heat, () => [
            ...osm6Part1(this.header('0', ' ', 0)),
            ...osm6BlankPart2()
        ]);
    }

    /** Start signal. */
    start(heat: OmegaOutputHeat, at = new Date()) {
        this.heat = {...heat, lanes: [...heat.lanes]};
        this.running = true;
        this.arrivals.clear();
        this.send('START', `E${heat.event} H${heat.heat}`, heat, () => [
            ...osm6Part1(this.header('2', 'S', 0)),
            ...osm6StartTimeOfDay(at)
        ]);
    }

    /** A split (`finished` false) or finish time; `time` in ALGE units. */
    laneTime(lane: number, time: number, meter: number, finished: boolean) {
        const heat = this.heat;
        const description = `L${lane} ${meter}m`;
        if (!heat || !this.isOpen) return;

        if (!isOsm6Lane(lane)) {
            this.log('time', description, false, 'OSM6 only supports lanes 0–9.');
            return;
        }
        if (heat.lapLength <= 0 || meter % heat.lapLength !== 0) {
            this.log('time', description, false, `OSM6 sends laps: ${meter}m is not a multiple of ${heat.lapLength}m.`);
            return;
        }
        const lap = meter / heat.lapLength;
        if (lap > OSM6_MAX_LAP) {
            this.log('time', description, false, `Lap ${lap} is above ${OSM6_MAX_LAP}.`);
            return;
        }

        const rank = (this.arrivals.get(lap) ?? 0) + 1;
        this.arrivals.set(lap, rank);
        this.send('time', `${description} (lap ${lap})${finished ? ' finished' : ''}`, heat, () => [
            ...osm6Part1(this.header('2', finished ? 'A' : 'I', rank)),
            ...osm6LaneTime(lane, lap, time)
        ]);
    }

    /** End of heat: Official end header with a blank Part 2; the receiver finishes the heat on this. */
    finish() {
        const heat = this.heat;
        if (!heat) return;
        this.running = false;
        this.send('STOP', `E${heat.event} H${heat.heat}`, heat, () => [
            ...osm6Part1(this.header('1', ' ', 0)),
            ...osm6BlankPart2()
        ]);
    }

    private header(messageType: Osm6Header['messageType'], timeKind: Osm6Header['timeKind'], rank: number): Osm6Header {
        const heat = this.heat!;
        return {
            messageType,
            timeKind,
            lanes: heat.lanes,
            laps: heat.lapLength > 0 ? Math.min(OSM6_MAX_LAP, Math.ceil(heat.distance / heat.lapLength)) : 0,
            event: heat.event,
            heat: heat.heat,
            rank
        };
    }

    private send(action: OmegaOutputActivity['action'], description: string, heat: OmegaOutputHeat, build: () => number[]) {
        if (!this.isOpen) return;
        if (heat.event < 1 || heat.event > OSM6_MAX_EVENT || heat.heat < 1 || heat.heat > OSM6_MAX_HEAT) {
            this.log(action, description, false, `OSM6 supports events 1–${OSM6_MAX_EVENT} and heats 1–${OSM6_MAX_HEAT}.`);
            return;
        }
        const bytes = build();
        void this.write(bytes).then(result => {
            this.log(action, description, result.success, result.success ? osm6Notation(bytes) : (result.error ?? 'write failed'));
        });
    }

    private async write(bytes: number[]): Promise<{success: boolean, error?: string}> {
        try {
            return await this.ipc!.invoke('serial-out:write', bytes);
        } catch (error) {
            return {success: false, error: error instanceof Error ? error.message : String(error)};
        }
    }

    private applyStatus(status: Partial<OmegaOutputStatus> | null) {
        const next: OmegaOutputStatus = {
            isOpen: Boolean(status?.isOpen),
            portPath: status?.portPath ?? null,
            error: status?.error ?? null
        };
        this.statusSubject.next(next);

        if (next.isOpen && !this.heartbeatSubscription) {
            this.heartbeatSubscription = interval(HEARTBEAT_MS).subscribe(() => void this.write(osm6Heartbeat()));
        } else if (!next.isOpen) {
            this.heartbeatSubscription?.unsubscribe();
            this.heartbeatSubscription = undefined;
        }
    }

    private log(action: OmegaOutputActivity['action'], description: string, ok: boolean, response: string) {
        this.ngZone.run(() => this.activitySubject.next({time: new Date(), action, description, ok, response}));
    }

    private get ipc(): any {
        return this.electronService.isElectron ? this.electronService.ipcRenderer : null;
    }
}
