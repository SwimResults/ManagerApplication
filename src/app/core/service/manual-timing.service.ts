import {inject, Injectable} from '@angular/core';
import {BehaviorSubject, interval, Subscription} from 'rxjs';
import {TimingStateService, createEmptyCompetitor, createEmptyCurrentHeat} from './timing-state.service';
import {ImportService} from './import.service';
import {OmegaOutputHeat, OmegaOutputService} from './omega-output.service';
import {State} from '../model/state.model';
import {Competitor} from '../model/current-heat.model';
import {millisecondsToAlgeTime} from '../function/manual-timing.functions';

export interface ManualLane {
    lane: number;
    name: string;
    team: string;
    year?: number;
}

/** The heat the operator has selected on the manual timing page. */
export interface ManualHeatSetup {
    event: number;
    heat: number;
    distance: number;
    /** Metres per lap (pool length); also the default split interval. */
    lapLength: number;
    style: string;
    lanes: ManualLane[];
}

// How often the running time is written into the shared timing state. Every write is
// broadcast to all windows over IPC (see docs/ipc-communication.md), so keep this coarse.
const RUNNING_TIME_PUSH_MS = 200;

/**
 * Manual live timing: the operator plays the role of the ALGE/OMEGA hardware.
 * Updates the shared TimingStateService (live view, display window) and sends
 * START / time / STOP through ImportService, exactly like the hardware services do.
 * With the OMEGA output port open, the same events also go out as OSM6 frames (OmegaOutputService).
 */
@Injectable({
    providedIn: 'root'
})
export class ManualTimingService {
    private timingState = inject(TimingStateService);
    private importService = inject(ImportService);
    private omegaOutput = inject(OmegaOutputService);

    private startedAt: number | null = null;
    private stoppedElapsed: number | null = null;
    private tickSubscription?: Subscription;

    private setupSubject = new BehaviorSubject<ManualHeatSetup | null>(null);
    /** Last heat applied to the timing state, so the page can restore its form after navigation. */
    setup = this.setupSubject.asObservable();

    get setupValue(): ManualHeatSetup | null {
        return this.setupSubject.value;
    }

    get isRunning(): boolean {
        return this.startedAt !== null && this.stoppedElapsed === null;
    }

    /** Stopwatch time in ALGE units: running, frozen after finish, or -1 before the first start. */
    elapsed(): number {
        if (this.stoppedElapsed !== null) return this.stoppedElapsed;
        if (this.startedAt === null) return -1;
        return millisecondsToAlgeTime(performance.now() - this.startedAt);
    }

    /** Puts heat and athletes into the timing state. Nothing is sent to SwimResults. */
    applySetup(setup: ManualHeatSetup) {
        if (this.isRunning) return;

        this.setupSubject.next(setup);
        this.clearStopwatch();

        const heat = createEmptyCurrentHeat();
        heat.event = setup.event;
        heat.heat = setup.heat;
        heat.distance = setup.distance;
        heat.laps = setup.lapLength > 0 ? Math.ceil(setup.distance / setup.lapLength) : 0;
        heat.style = setup.style;
        for (const lane of setup.lanes) {
            const competitor = createEmptyCompetitor(lane.lane);
            // The live view shows "first_name last_name"; the API only has the full name.
            competitor.first_name = lane.name;
            competitor.team = lane.team;
            competitor.year = lane.year || undefined;
            heat.competitors.set(lane.lane, competitor);
        }

        this.timingState.setCurrentHeat(heat);
        this.timingState.setState(heat.event > 0 && heat.heat > 0 ? State.READY : State.NOT_RUNNING);
        if (heat.event > 0 && heat.heat > 0) this.omegaOutput.ready(this.omegaHeat(setup));
    }

    /** Start signal: resets split times, starts the stopwatch and sends START. */
    start(): boolean {
        const heat = this.timingState.currentHeatValue;
        if (this.isRunning || heat.event <= 0 || heat.heat <= 0) return false;

        this.startedAt = performance.now();
        this.stoppedElapsed = null;

        this.timingState.mutateCurrentHeat(h => {
            h.runningTime = 0;
            h.competitors.forEach(c => this.resetCompetitorTimes(c));
        });
        this.timingState.setState(State.RUNNING);
        this.timingState.emitHeatStarted('manual');
        this.importService.startHeat(heat.event, heat.heat);
        if (this.setupValue) this.omegaOutput.start(this.omegaHeat(this.setupValue));

        this.tickSubscription = interval(RUNNING_TIME_PUSH_MS).subscribe(() => {
            this.timingState.mutateCurrentHeat(h => h.runningTime = this.elapsed());
        });
        return true;
    }

    /** A split or finish time for one lane. `time` is in ALGE units. */
    laneTime(lane: number, time: number, meter: number, finished: boolean) {
        const lapLength = this.setupValue?.lapLength ?? 0;
        this.timingState.mutateCurrentHeat(h => {
            const competitor = this.timingState.getOrCreateCompetitor(lane);
            competitor.splits.set(meter, time);
            if (meter >= competitor.lapM) {
                competitor.lapM = meter;
                competitor.lap = lapLength > 0 ? Math.ceil(meter / lapLength) : competitor.lap + 1;
            }
        });
        const {event, heat} = this.timingState.currentHeatValue;
        this.importService.laneTime(lane, time, meter, finished, {event, heat});
        this.omegaOutput.laneTime(lane, time, meter, finished);
    }

    /** End of heat: stops the stopwatch and sends STOP. Split times stay visible until the next start. */
    finish() {
        const heat = this.timingState.currentHeatValue;
        this.stopTicking();
        if (this.startedAt !== null && this.stoppedElapsed === null) {
            this.stoppedElapsed = this.elapsed();
        }

        this.timingState.mutateCurrentHeat(h => h.runningTime = this.stoppedElapsed ?? -1);
        this.timingState.emitHeatFinished('manual');
        this.timingState.setState(State.READY);
        this.importService.stopHeat(heat.event, heat.heat);
        this.omegaOutput.finish();
    }

    /** Local reset only (e.g. false start); nothing is sent. */
    reset() {
        this.clearStopwatch();
        this.timingState.mutateCurrentHeat(h => {
            h.runningTime = -1;
            h.competitors.forEach(c => this.resetCompetitorTimes(c));
        });
        this.timingState.setState(this.timingState.currentHeatValue.event > 0 ? State.READY : State.NOT_RUNNING);
    }

    private omegaHeat(setup: ManualHeatSetup): OmegaOutputHeat {
        return {
            event: setup.event,
            heat: setup.heat,
            distance: setup.distance,
            lapLength: setup.lapLength,
            lanes: setup.lanes.map(l => l.lane)
        };
    }

    private clearStopwatch() {
        this.stopTicking();
        this.startedAt = null;
        this.stoppedElapsed = null;
    }

    private stopTicking() {
        this.tickSubscription?.unsubscribe();
        this.tickSubscription = undefined;
    }

    private resetCompetitorTimes(competitor: Competitor) {
        competitor.splits = new Map<number, number>();
        competitor.lap = 0;
        competitor.lapM = 0;
    }
}
