import {inject, Injectable, OnDestroy} from '@angular/core';
import {TranslateService} from '@ngx-translate/core';
import {BehaviorSubject, Subscription, timer} from 'rxjs';
import {EventService, HeatService, LiveService, LiveStatus, MeetingEvent, MeetingImpl, Start, StartService} from '@swimresults/angular';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {ElectronService} from '../../core/service/electron.service';
import {TimingStateService} from '../../core/service/timing-state.service';
import {CurrentHeatModel} from '../../core/model/current-heat.model';
import {
  buildDisplayModel, DEFAULT_BUILD_OPTIONS, DisplayApiHeat, DisplayBuildOptions, DisplayModelInput, DisplayStart,
  eventsAfter, nextHeatInEvent, plannedStartOf, toDisplayEvent, toDisplayMeeting, toDisplayStart, Translator
} from '../functions/display-model.functions';
import {DisplayModelService} from './display-model.service';
import {isDisplayUrl, isDisplayWindow} from '../functions/display-window.functions';
import {DisplayConfigService} from './display-config.service';
import {DisplayMeetingStatus, DisplayTimeline} from '../model/display-model';

/** How often the live status (breaks) is polled while a meeting is selected. */
export const LIVE_STATUS_POLL_MS = 30_000;

/** Live status → model; the manual message only if it replaces the status or is shown as info. */
export function toMeetingStatus(status: LiveStatus | null | undefined): DisplayMeetingStatus | undefined {
  if (!status?.type) return undefined;
  return {
    type: status.type,
    text: status.message?.text || undefined,
    until: status.starts_at || undefined,
  };
}

interface HeatKey {
  event: number;
  heat: number;
}

interface CachedStarts {
  starts: DisplayStart[];
  plannedStart?: string;
}

const keyOf = (event: number, heat: number) => `${event}/${heat}`;
const NO_STARTS: DisplayStart[] = [];

// kept here for the existing imports; they live in display-window.functions so core services can use them
export {isDisplayUrl, isDisplayWindow};

function timingNames(heat: CurrentHeatModel): Record<number, string> {
  const names: Record<number, string> = {};
  heat.competitors.forEach((c, lane) => {
    const name = `${c.first_name ?? ''} ${c.last_name ?? ''}`.trim();
    if (name) names[lane] = name;
  });
  return names;
}

/**
 * Builds the DisplayModel in the main window: timing state + finish snapshot + SwimResults API data
 * (event, start list, heat count, next heat), and publishes it via DisplayModelService.
 * API data is cached per meeting; responses that arrive after a meeting change are dropped. A missing meeting or
 * API errors never block the display: the model then has timing data only.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplayDataService implements OnDestroy {
  private timingState = inject(TimingStateService);
  private currentMeetingService = inject(CurrentMeetingService);
  private eventService = inject(EventService);
  private startService = inject(StartService);
  private heatService = inject(HeatService);
  private liveService = inject(LiveService);
  private translate = inject(TranslateService);
  private electron = inject(ElectronService);
  private displayModel = inject(DisplayModelService);
  private displayConfig = inject(DisplayConfigService);

  private currentStartsSubject = new BehaviorSubject<{event: number; heat: number; starts: DisplayStart[]}>({event: 0, heat: 0, starts: NO_STARTS});
  /** Start list of the timing state's current heat (empty while loading, without a meeting or on errors). */
  currentStarts = this.currentStartsSubject.asObservable();

  /** Build options. `nameSource` follows the display config; sort key/ranking are re-applied per profile by the renderer. */
  options: DisplayBuildOptions = {...DEFAULT_BUILD_OPTIONS};

  private subscriptions = new Subscription();
  private started = false;

  private meeting?: MeetingImpl;
  /** Increments on meeting change; responses of an older generation are ignored. */
  private generation = 0;
  private events = new Map<number, MeetingEvent>();
  private eventOrder: number[] = [];
  private eventsLoading = new Set<number>();
  /** null = loading. */
  private starts = new Map<string, CachedStarts | null>();
  /** null = loading. */
  private heatCounts = new Map<number, number | null>();

  private currentKey = '';
  private lastTimingNames: Record<number, string> = {};
  private staleTimingNames: Record<number, string> = {};
  private finish?: {heat: CurrentHeatModel; at: string; staleTimingNames: Record<number, string>};
  private timeline: DisplayTimeline = {};
  private meetingStatus?: DisplayMeetingStatus;
  private liveStatusSubscription?: Subscription;
  private next?: HeatKey;

  // Start high so a reloaded main window never repeats a version main.js already has.
  private version = Date.now();
  private lastPublished = '';

  /** Starts building. Does nothing in a display window (Electron) or when already started. */
  start() {
    if (this.started || (this.electron.isElectron && isDisplayWindow())) return;
    this.started = true;

    this.subscriptions.add(this.currentMeetingService.currentMeeting.subscribe(m => this.onMeeting(m)));
    this.subscriptions.add(this.timingState.currentHeat.subscribe(h => this.onHeat(h)));
    this.subscriptions.add(this.timingState.state.subscribe(() => this.rebuild()));
    this.subscriptions.add(this.timingState.heatStarted.subscribe(e => {
      this.finish = undefined;
      this.timeline = {...this.timeline, startedAt: e.at};
      this.rebuild();
    }));
    this.subscriptions.add(this.timingState.heatFinished.subscribe(e => {
      // The result uses the names the live lanes showed: names left over from the previous heat stay ignored.
      const sameHeat = keyOf(e.heat.event, e.heat.heat) === this.currentKey;
      this.finish = {heat: e.heat, at: e.at, staleTimingNames: sameHeat ? {...this.staleTimingNames} : {}};
      this.timeline = {...this.timeline, finishedAt: e.at};
      this.ensureHeat(e.heat.event, e.heat.heat);
      this.rebuild();
    }));
    this.subscriptions.add(this.translate.onLangChange.subscribe(() => this.rebuild()));
    this.subscriptions.add(this.displayConfig.config.subscribe(config => {
      this.options = {...this.options, nameSource: config.nameSource};
      this.rebuild();
    }));
  }

  ngOnDestroy() {
    this.subscriptions.unsubscribe();
    this.liveStatusSubscription?.unsubscribe();
  }

  // --- inputs ---------------------------------------------------------------------------------------

  private onMeeting(meeting: MeetingImpl) {
    const id = meeting?.meet_id || undefined;
    if (id === this.meeting?.meet_id && meeting === this.meeting) return;

    this.generation++;
    this.meeting = id ? meeting : undefined;
    this.events.clear();
    this.eventOrder = [];
    this.eventsLoading.clear();
    this.starts.clear();
    this.heatCounts.clear();
    this.next = undefined;
    this.meetingStatus = undefined;
    this.liveStatusSubscription?.unsubscribe();
    this.liveStatusSubscription = undefined;

    if (id) {
      const generation = this.generation;
      this.eventService.getEventsByMeeting(id).subscribe({
        next: events => {
          if (generation !== this.generation) return;
          for (const event of events ?? []) {
            if (event.number) this.events.set(event.number, event);
          }
          this.eventOrder = [...this.events.keys()].sort((a, b) => a - b);
          this.resolveNext();
          this.rebuild();
        },
        error: error => console.warn('[DisplayDataService] Loading events failed:', error),
      });
      this.pollLiveStatus(id);
      const heat = this.timingState.currentHeatValue;
      this.ensureHeat(heat.event, heat.heat);
      if (this.finish) this.ensureHeat(this.finish.heat.event, this.finish.heat.heat);
      this.resolveNext();
    }
    this.rebuild();
  }

  private onHeat(heat: CurrentHeatModel) {
    const names = timingNames(heat);
    const key = keyOf(heat.event, heat.heat);
    if (key !== this.currentKey) {
      // Names still in the timing state from the previous heat must not override the new start list.
      this.staleTimingNames = {};
      for (const [lane, name] of Object.entries(this.lastTimingNames)) {
        if (names[+lane] === name) this.staleTimingNames[+lane] = name;
      }
      this.currentKey = key;
      if (heat.event > 0 || heat.heat > 0) this.timeline = {...this.timeline, heatSetAt: new Date().toISOString()};
      this.ensureHeat(heat.event, heat.heat);
      this.resolveNext();
    }
    this.lastTimingNames = names;
    this.rebuild();
  }

  // --- API loading ----------------------------------------------------------------------------------

  /** Live status (break, next start) for the automatic break scene. Errors keep the last status. */
  private pollLiveStatus(meetId: string) {
    const generation = this.generation;
    this.liveStatusSubscription = timer(0, LIVE_STATUS_POLL_MS).subscribe(() => {
      this.liveService.getLiveStatus(meetId).subscribe({
        next: status => {
          if (generation !== this.generation) return;
          this.meetingStatus = toMeetingStatus(status);
          this.rebuild();
        },
        error: error => console.warn('[DisplayDataService] Loading the live status failed:', error),
      });
    });
  }

  /** Loads event, starts and heat count of a heat once (cached). */
  private ensureHeat(event: number, heat: number) {
    const meetId = this.meeting?.meet_id;
    if (!meetId || event <= 0 || heat <= 0) return;
    this.ensureEvent(event);
    this.ensureHeatCount(event);

    const key = keyOf(event, heat);
    if (this.starts.has(key)) return;
    this.starts.set(key, null);
    const generation = this.generation;
    this.startService.getStartsByMeetingAndEventAndHeat(meetId, event, heat).subscribe({
      next: starts => {
        if (generation !== this.generation) return;
        this.starts.set(key, {
          starts: (starts ?? []).map(s => toDisplayStart(s, this.translator)).filter((s): s is DisplayStart => !!s),
          plannedStart: plannedStartOf(starts ?? []),
        });
        this.rebuild();
      },
      error: error => {
        if (generation !== this.generation) return;
        console.warn(`[DisplayDataService] Loading starts ${key} failed:`, error);
        this.starts.set(key, {starts: []});
        this.rebuild();
      },
    });
  }

  private ensureEvent(event: number) {
    const meetId = this.meeting?.meet_id;
    if (!meetId || this.events.has(event) || this.eventsLoading.has(event)) return;
    this.eventsLoading.add(event);
    const generation = this.generation;
    this.eventService.getEventByMeetingAndNumber(meetId, event).subscribe({
      next: data => {
        if (generation !== this.generation) return;
        this.eventsLoading.delete(event);
        if (data) this.events.set(event, data);
        this.rebuild();
      },
      error: error => console.warn(`[DisplayDataService] Loading event ${event} failed:`, error),
    });
  }

  private ensureHeatCount(event: number) {
    const meetId = this.meeting?.meet_id;
    if (!meetId || this.heatCounts.has(event)) return;
    this.heatCounts.set(event, null);
    const generation = this.generation;
    const done = (count: number) => {
      if (generation !== this.generation) return;
      this.heatCounts.set(event, count);
      this.resolveNext();
      this.rebuild();
    };
    this.heatService.getEventHeatInfo(meetId, event).subscribe({
      next: info => done(info?.amount ?? 0),
      error: error => {
        console.warn(`[DisplayDataService] Loading heat count of event ${event} failed:`, error);
        done(0);
      },
    });
  }

  /**
   * Next heat: same event heat + 1 while heats are left, else heat 1 of the next event (in event number order) that
   * has heats. Heat counts load lazily; this runs again when one arrives. Its start list is prefetched.
   */
  private resolveNext() {
    const {event, heat} = this.timingState.currentHeatValue;
    this.next = undefined;
    if (!this.meeting || event <= 0 || heat <= 0) return;

    const count = this.heatCounts.get(event);
    if (count === undefined) {
      this.ensureHeatCount(event);
      return;
    }
    if (count === null) return;

    const inEvent = nextHeatInEvent(heat, count);
    if (inEvent !== null) {
      this.next = {event, heat: inEvent};
    } else {
      for (const candidate of eventsAfter(event, this.eventOrder)) {
        const candidateCount = this.heatCounts.get(candidate);
        if (candidateCount === undefined) {
          this.ensureHeatCount(candidate);
          return;
        }
        if (candidateCount === null) return;
        if (candidateCount > 0) {
          this.next = {event: candidate, heat: 1};
          break;
        }
      }
    }
    if (this.next) this.ensureHeat(this.next.event, this.next.heat);
  }

  // --- build ----------------------------------------------------------------------------------------

  private translator: Translator = (key, fallback) => {
    const value = this.translate.instant(key);
    return typeof value === 'string' && value && value !== key ? value : fallback;
  };

  private apiHeat(event: number, heat: number): DisplayApiHeat | undefined {
    if (!this.meeting) return undefined;
    const meetingEvent = this.events.get(event);
    const cached = this.starts.get(keyOf(event, heat));
    return {
      event: meetingEvent ? toDisplayEvent(meetingEvent, this.translator) : undefined,
      heatCount: this.heatCounts.get(event) || undefined,
      plannedStart: cached?.plannedStart,
      starts: cached?.starts ?? [],
    };
  }

  private publishCurrentStarts(heat: CurrentHeatModel) {
    const starts = (this.meeting && this.starts.get(keyOf(heat.event, heat.heat))?.starts) || NO_STARTS;
    const last = this.currentStartsSubject.value;
    if (last.event === heat.event && last.heat === heat.heat && last.starts === starts) return;
    this.currentStartsSubject.next({event: heat.event, heat: heat.heat, starts});
  }

  private rebuild() {
    if (!this.started) return;
    const heat = this.timingState.currentHeatValue;
    this.publishCurrentStarts(heat);

    let next: DisplayModelInput['next'];
    if (this.next) {
      const event = this.events.get(this.next.event);
      const cached = this.starts.get(keyOf(this.next.event, this.next.heat));
      if (event && cached) {
        next = {
          event: toDisplayEvent(event, this.translator),
          heat: {number: this.next.heat, count: this.heatCounts.get(this.next.event) || undefined, plannedStart: cached.plannedStart},
          starts: cached.starts,
        };
      }
    }

    const model = buildDisplayModel({
      version: 0,
      timing: {heat, state: this.timingState.stateValue},
      meeting: toDisplayMeeting(this.meeting),
      // 0 means "not set" in the API (Go zero value), as on the manual timing page
      firstLane: this.meeting?.location?.first_lane || undefined,
      laneCount: this.meeting?.location?.lanes,
      current: this.apiHeat(heat.event, heat.heat),
      finish: this.finish ? {...this.finish, api: this.apiHeat(this.finish.heat.event, this.finish.heat.heat)} : undefined,
      next,
      staleTimingNames: this.staleTimingNames,
      timeline: this.timeline,
      meetingStatus: this.meetingStatus,
      options: this.options,
    });

    const serialized = JSON.stringify(model);
    if (serialized === this.lastPublished) return;
    this.lastPublished = serialized;
    this.displayModel.publish({...model, version: ++this.version});
  }
}
