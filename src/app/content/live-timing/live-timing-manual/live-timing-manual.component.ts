import {Component, inject, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {interval, Subscription} from 'rxjs';
import {DatePipe} from '@angular/common';
import {MatIcon} from '@angular/material/icon';
import {MatTooltip} from '@angular/material/tooltip';
import {EventService, Heat, HeatImpl, HeatService, MeetingEvent, MeetingImpl, StartImpl, StartService} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {CurrentMeetingService} from '../../../core/service/current-meeting.service';
import {ImportService} from '../../../core/service/import.service';
import {OmegaOutputService, OmegaOutputSettings, OmegaOutputStatus} from '../../../core/service/omega-output.service';
import {SerialComService, SerialParity, SerialPortInfo} from '../../../core/service/serial-com.service';
import {ManualHeatSetup, ManualLane, ManualTimingService} from '../../../core/service/manual-timing.service';
import {AlgeService} from '../../../core/service/alge.service';
import {OmegaService} from '../../../core/service/omega.service';
import {DialogService} from '../../../core/service/dialog/dialog.service';
import {TimingStateService} from '../../../core/service/timing-state.service';
import {CurrentHeatModel} from '../../../core/model/current-heat.model';
import {ConnectionState, State} from '../../../core/model/state.model';
import {getClassForConnectionState, getClassForState} from '../../../core/function/live-timing.functions';
import {formatAlgeTime, MIN_SENDABLE_TIME, nextSplitMeters, parseTimeInput} from '../../../core/function/manual-timing.functions';
import {TimingQueueComponent} from '../timing-queue/timing-queue.component';
import {DisplayControlComponent} from '../../../display/control/display-control.component';

interface LaneRow {
    lane: number;
    name: string;
    team: string;
    year: number;
    meter: number;
    timeInput: string;
    finished: boolean;
    error: string;
}

/** One line of the "sent data" log: SwimResults requests and OMEGA output frames. */
interface ActivityEntry {
    time: Date;
    action: string;
    description: string;
    ok: boolean;
    response: string;
}

const DEFAULT_LANES = 8;
const DEFAULT_LAP_LENGTH = 50;
const ACTIVITY_LOG_SIZE = 30;

@Component({
    selector: 'sr-live-timing-manual',
    imports: [GroupBoxComponent, FormsModule, TranslatePipe, DatePipe, MatIcon, MatTooltip, DisplayControlComponent, TimingQueueComponent],
    templateUrl: './live-timing-manual.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './live-timing-manual.component.scss'
})
export class LiveTimingManualComponent implements OnDestroy {
    private manualTiming = inject(ManualTimingService);
    private importService = inject(ImportService);
    private currentMeetingService = inject(CurrentMeetingService);
    private eventService = inject(EventService);
    private startService = inject(StartService);
    private heatService = inject(HeatService);
    private algeService = inject(AlgeService);
    private omegaService = inject(OmegaService);
    private dialogService = inject(DialogService);
    private timingState = inject(TimingStateService);
    private translateService = inject(TranslateService);
    private serialComService = inject(SerialComService);
    protected omegaOutput = inject(OmegaOutputService);

    private subscriptions: Subscription[] = [];

    meeting?: MeetingImpl;
    events: MeetingEvent[] = [];

    // heat form
    eventNumber = 0;
    heatNumber = 0;
    distance = 0;
    lapLength = DEFAULT_LAP_LENGTH;
    style = '';
    firstLane = 1;
    laneCount = DEFAULT_LANES;

    // start list of the selected event, by heat number
    heatStarts = new Map<number, StartImpl[]>();
    heatData = new Map<number, HeatImpl>();
    heatNumbers: number[] = [];
    loadingStarts = false;
    loadError = '';

    rows: LaneRow[] = [];

    currentHeat?: CurrentHeatModel;
    state: State = State.NOT_RUNNING;
    srState: ConnectionState | string = ConnectionState.DISCONNECTED;
    liveTimingActive = false;
    apiUrl = '';
    hardwareActive = false;
    private algeConnected = false;
    private omegaConnected = false;

    stopwatch = formatAlgeTime(-1);
    activity: ActivityEntry[] = [];

    // OMEGA output (OSM6 over a serial port)
    omegaPorts: SerialPortInfo[] = [];
    omegaSettings: OmegaOutputSettings = this.omegaOutput.settingsValue;
    omegaStatus: OmegaOutputStatus = {isOpen: false, portPath: null, error: null};
    omegaBusy = false;
    omegaInputPort: string | null = null;
    readonly dataBitOptions: Array<5 | 6 | 7 | 8> = [5, 6, 7, 8];
    readonly stopBitOptions: Array<1 | 2> = [1, 2];
    readonly parityOptions: SerialParity[] = ['none', 'even', 'odd', 'mark', 'space'];

    constructor() {
        this.restoreFromService(this.manualTiming.setupValue);

        this.subscriptions.push(
            this.currentMeetingService.currentMeeting.subscribe(meeting => this.onMeetingChange(meeting)),
            this.algeService.currentHeat.subscribe(heat => this.currentHeat = heat),
            this.algeService.state.subscribe(state => this.state = state),
            this.importService.srState.subscribe(state => this.srState = state),
            this.importService.liveTimingActive.subscribe(active => this.liveTimingActive = active),
            this.importService.config.subscribe(config => this.apiUrl = config.apiUrl),
            this.importService.activity.subscribe(entry => this.addActivity(entry)),
            this.omegaOutput.activity.subscribe(entry => this.addActivity({...entry, action: 'OMEGA ' + entry.action})),
            this.omegaOutput.settings.subscribe(settings => this.omegaSettings = {...settings}),
            this.omegaOutput.status.subscribe(status => this.omegaStatus = status),
            this.serialComService.status.subscribe(status => this.omegaInputPort = status.isListening ? status.portPath : null),
            this.algeService.algeState.subscribe(state => {
                this.algeConnected = state === ConnectionState.CONNECTED;
                this.hardwareActive = this.algeConnected || this.omegaConnected;
            }),
            this.omegaService.omegaState.subscribe(state => {
                this.omegaConnected = state === ConnectionState.CONNECTED;
                this.hardwareActive = this.algeConnected || this.omegaConnected;
            }),
            interval(50).subscribe(() => this.stopwatch = formatAlgeTime(this.manualTiming.elapsed())),
        );
        if (this.omegaOutput.available) void this.refreshOmegaPorts();
    }

    ngOnDestroy() {
        this.subscriptions.forEach(s => s.unsubscribe());
    }

    get running(): boolean {
        return this.manualTiming.isRunning;
    }

    get canStart(): boolean {
        return !this.running && this.eventNumber > 0 && this.heatNumber > 0;
    }

    // --- meeting, events, heats -------------------------------------------------------------

    private onMeetingChange(meeting: MeetingImpl) {
        if (meeting?.meet_id === this.meeting?.meet_id) return;
        this.meeting = meeting;
        this.events = [];
        this.heatStarts.clear();
        this.heatData.clear();
        this.heatNumbers = [];

        if (!meeting?.meet_id) return;

        this.firstLane = meeting.location?.first_lane || 1;
        this.laneCount = meeting.location?.lanes || DEFAULT_LANES;
        if (!this.manualTiming.setupValue) {
            this.rows = this.buildRows();
        }

        this.eventService.getEventsByMeeting(meeting.meet_id).subscribe({
            next: events => {
                this.events = [...events].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
                // keep the restored heat, just load its start list for the heat selector
                if (this.eventNumber > 0) this.fetchStarts(this.eventNumber, null);
            },
            error: () => this.loadError = 'MANUAL_TIMING.ERROR.LOAD_EVENTS'
        });
    }

    onEventSelected(eventNumber: number, heatNumber = 1) {
        this.eventNumber = Number(eventNumber);
        const event = this.events.find(e => e.number === this.eventNumber);
        if (event) {
            this.distance = event.distance ?? 0;
            this.style = this.styleName(event);
        }
        this.fetchStarts(this.eventNumber, heatNumber);
    }

    /** Loads the start list of an event. With `selectHeat` set, that heat is selected and applied afterwards. */
    private fetchStarts(eventNumber: number, selectHeat: number | null) {
        this.heatStarts.clear();
        this.heatData.clear();
        this.heatNumbers = [];
        this.loadError = '';

        if (!this.meeting?.meet_id || eventNumber <= 0) {
            if (selectHeat !== null) this.onHeatSelected(selectHeat);
            return;
        }

        this.loadingStarts = true;
        this.startService.getStartsByMeetingAndEvent(this.meeting.meet_id, eventNumber).subscribe({
            next: starts => {
                for (const start of starts ?? []) {
                    if (start.heat_number <= 0) continue;
                    if (!this.heatStarts.has(start.heat_number)) {
                        this.heatStarts.set(start.heat_number, []);
                        if (start.heat) this.heatData.set(start.heat_number, new HeatImpl(start.heat));
                    }
                    this.heatStarts.get(start.heat_number)!.push(new StartImpl(start));
                }
                this.heatNumbers = [...this.heatStarts.keys()].sort((a, b) => a - b);
                this.loadingStarts = false;
                if (selectHeat !== null) this.onHeatSelected(selectHeat);
            },
            error: () => {
                this.loadingStarts = false;
                this.loadError = 'MANUAL_TIMING.ERROR.LOAD_STARTS';
                if (selectHeat !== null) this.onHeatSelected(selectHeat);
            }
        });
    }

    onHeatSelected(heatNumber: number) {
        this.heatNumber = Number(heatNumber);
        this.rows = this.buildRows();
        this.apply();
    }

    /** Event, heat, distance or lap length typed in by hand. */
    onHeatFieldChanged() {
        this.rows = this.buildRows();
        this.apply();
    }

    loadCurrentHeatFromApi() {
        if (!this.meeting?.meet_id) return;
        this.heatService.getCurrentAndNextHeat(this.meeting.meet_id).subscribe({
            next: data => {
                const current = data.current;
                const target = current && !this.isFinished(current) ? current : (data.next ?? current);
                if (target?.event && target.number) {
                    this.onEventSelected(target.event, target.number);
                }
            },
            error: () => this.loadError = 'MANUAL_TIMING.ERROR.LOAD_CURRENT'
        });
    }

    nextHeat() {
        const nextInEvent = this.heatNumbers.find(h => h > this.heatNumber);
        if (nextInEvent !== undefined) {
            this.onHeatSelected(nextInEvent);
            return;
        }
        const nextEvent = this.events.find(e => (e.number ?? 0) > this.eventNumber);
        if (nextEvent?.number) {
            this.onEventSelected(nextEvent.number, 1);
        } else if (this.heatNumbers.length === 0) {
            // no start list: just count up
            this.heatNumber++;
            this.onHeatFieldChanged();
        }
    }

    openHeatTimes() {
        const heat = this.heatData.get(this.heatNumber);
        if (heat) this.dialogService.openHeatTimeUpdateDialog(heat);
    }

    get selectedHeat(): HeatImpl | undefined {
        return this.heatData.get(this.heatNumber);
    }

    private buildRows(): LaneRow[] {
        const starts = this.heatStarts.get(this.heatNumber) ?? [];
        const lanes = new Set<number>();
        for (let i = 0; i < this.laneCount; i++) lanes.add(this.firstLane + i);
        starts.forEach(s => lanes.add(s.lane));

        return [...lanes].filter(l => l > 0).sort((a, b) => a - b).map(lane => {
            const start = starts.find(s => s.lane === lane);
            return this.newRow({
                lane,
                name: start?.athlete_name ?? '',
                team: start?.athlete_team_name ?? '',
                year: start?.athlete_year ?? 0,
            });
        });
    }

    private newRow(lane: ManualLane): LaneRow {
        const meter = nextSplitMeters(0, this.lapLength, this.distance);
        return {
            lane: lane.lane,
            name: lane.name,
            team: lane.team,
            year: lane.year ?? 0,
            meter,
            timeInput: '',
            finished: this.distance > 0 && meter >= this.distance,
            error: ''
        };
    }

    private apply() {
        const setup: ManualHeatSetup = {
            event: this.eventNumber,
            heat: this.heatNumber,
            distance: this.distance,
            lapLength: this.lapLength,
            style: this.style,
            lanes: this.rows.map(r => ({lane: r.lane, name: r.name, team: r.team, year: r.year}))
        };
        this.manualTiming.applySetup(setup);
    }

    private restoreFromService(setup: ManualHeatSetup | null) {
        if (!setup) {
            this.rows = this.buildRows();
            return;
        }
        this.eventNumber = setup.event;
        this.heatNumber = setup.heat;
        this.distance = setup.distance;
        this.lapLength = setup.lapLength;
        this.style = setup.style;

        const competitors = this.manualTiming.isRunning ? this.currentCompetitors() : new Map<number, number>();
        this.rows = setup.lanes.map(lane => {
            const row = this.newRow(lane);
            const lapM = competitors.get(lane.lane) ?? 0;
            if (lapM > 0) {
                row.meter = nextSplitMeters(lapM, this.lapLength, this.distance);
                row.finished = this.distance > 0 && row.meter >= this.distance;
            }
            return row;
        });
    }

    private currentCompetitors(): Map<number, number> {
        const result = new Map<number, number>();
        this.timingState.currentHeatValue.competitors?.forEach(c => result.set(c.lane, c.lapM));
        return result;
    }

    // --- timing -------------------------------------------------------------------------------

    toggleLiveTiming() {
        if (this.liveTimingActive) {
            this.importService.setLiveTimingActive(false);
        } else {
            this.importService.setLiveTimingActive(true);
            this.importService.sendPing();
        }
    }

    start() {
        if (!this.canStart) return;
        this.apply();
        if (this.manualTiming.start()) {
            this.rows.forEach(row => this.resetRowProgress(row));
        }
    }

    finish() {
        this.manualTiming.finish();
    }

    reset() {
        this.manualTiming.reset();
        this.rows.forEach(row => this.resetRowProgress(row));
    }

    /** Takes the stopwatch time for a lane and sends it right away. */
    takeTime(row: LaneRow) {
        const time = this.manualTiming.elapsed();
        if (!this.running || time < MIN_SENDABLE_TIME) {
            row.error = 'MANUAL_TIMING.ERROR.NOT_RUNNING';
            return;
        }
        this.send(row, time);
    }

    sendTyped(row: LaneRow) {
        const time = parseTimeInput(row.timeInput);
        if (time === null) {
            row.error = 'MANUAL_TIMING.ERROR.INVALID_TIME';
            return;
        }
        if (time < MIN_SENDABLE_TIME) {
            row.error = 'MANUAL_TIMING.ERROR.TIME_TOO_SHORT';
            return;
        }
        this.send(row, time);
    }

    private send(row: LaneRow, time: number) {
        if (!row.meter || row.meter <= 0) {
            row.error = 'MANUAL_TIMING.ERROR.INVALID_METER';
            return;
        }
        if (this.eventNumber <= 0 || this.heatNumber <= 0) {
            row.error = 'MANUAL_TIMING.ERROR.NO_HEAT';
            return;
        }

        this.manualTiming.laneTime(row.lane, time, row.meter, row.finished);

        row.error = '';
        row.timeInput = '';
        if (!row.finished) {
            row.meter = nextSplitMeters(row.meter, this.lapLength, this.distance);
            row.finished = this.distance > 0 && row.meter >= this.distance;
        }
    }

    onMeterChanged(row: LaneRow) {
        row.finished = this.distance > 0 && row.meter >= this.distance;
    }

    private resetRowProgress(row: LaneRow) {
        row.meter = nextSplitMeters(0, this.lapLength, this.distance);
        row.finished = this.distance > 0 && row.meter >= this.distance;
        row.timeInput = '';
        row.error = '';
    }

    // --- OMEGA output ---------------------------------------------------------------------------

    async refreshOmegaPorts() {
        this.omegaPorts = await this.serialComService.listPorts();
    }

    saveOmegaSettings() {
        void this.omegaOutput.saveSettings({...this.omegaSettings, baudRate: Number(this.omegaSettings.baudRate)});
    }

    async toggleOmegaOutput() {
        if (this.omegaBusy) return;
        this.omegaBusy = true;
        try {
            if (this.omegaStatus.isOpen) {
                await this.omegaOutput.close();
            } else {
                await this.omegaOutput.saveSettings({...this.omegaSettings, baudRate: Number(this.omegaSettings.baudRate)});
                await this.omegaOutput.open();
            }
        } finally {
            this.omegaBusy = false;
        }
    }

    private addActivity(entry: ActivityEntry) {
        this.activity = [entry, ...this.activity].slice(0, ACTIVITY_LOG_SIZE);
    }

    // --- display helpers ----------------------------------------------------------------------

    splitsFor(lane: number): {meter: number, time: string}[] {
        const competitor = this.currentHeat?.competitors?.get(lane);
        if (!competitor) return [];
        return [...competitor.splits.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([meter, time]) => ({meter, time: formatAlgeTime(time)}));
    }

    eventLabel(event: MeetingEvent): string {
        const distance = event.relay_distance ? event.relay_distance : event.distance;
        const gender = event.gender ? this.translateOr('COMMON.GENDER.' + event.gender + '.NAME', event.gender) : '';
        return [`${event.number}`, '–', `${distance}m`, this.styleName(event), event.name_extension ?? '', gender]
            .filter(p => p).join(' ');
    }

    private styleName(event: MeetingEvent): string {
        const name = event.style?.name ?? '';
        return name ? this.translateOr('COMMON.STYLE.' + name + '.NAME', name) : '';
    }

    private translateOr(key: string, fallback: string): string {
        const value = this.translateService.instant(key);
        return value && value !== key ? value : fallback;
    }

    private isFinished(heat: Heat): boolean {
        // Go zero times ("0001-01-01T00:00:00Z") mean "not set"
        return !!heat.finished_at && new Date(heat.finished_at).getFullYear() > 2000;
    }

    protected readonly getClassForState = getClassForState;
    protected readonly getClassForConnectionState = getClassForConnectionState;
}
