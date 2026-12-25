import {Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, interval, Observable, ReplaySubject, Subject, Subscription, switchMap, timer} from 'rxjs';
import {MAX_LOG_MESSAGES} from '../function/live-timing.functions';
import {CurrentHeatModel} from '../model/current-heat.model';
import {ConnectionState, State} from '../model/state.model';
import {ElectronService} from './electron.service';
import {ImportService} from './import.service';
import {SerialComService, SerialConnectionStatus, SerialMessage, SerialPortConfig, SerialPortInfo} from './serial-com.service';
import {TimingStateService} from './timing-state.service';
import {OmegaLivetimingSettings, OmegaLivetimingSettingsImpl, OmegaParserMode} from '../model/omega-livetiming-settings.model';
import {millisecondsToAlgeTime} from '../function/manual-timing.functions';
import {isDisplayWindow} from '../../display/functions/display-window.functions';

interface OSM6Part1Frame {
  messageType: string;
  timeKind: string;
  timeType: string;
  event: number;
  heat: number;
  lapNumber: number;
  rank: number;
}

interface OSM6Part2Frame {
  lane: number;
  lap: number;
  time: number;
}

type OSM6Frame =
  | {kind: 'heartbeat'}
  | {kind: 'part1'; frame: OSM6Part1Frame}
  | {kind: 'part2'; frame: OSM6Part2Frame};

type UNT4Frame =
  | {kind: 'set'; event: number; heat: number}
  | {kind: 'rolling'; runningTime: number}
  | {kind: 'split'; lane: number; time: number};

@Injectable({
  providedIn: 'root'
})
export class OmegaService {
  private static readonly OMEGA_TIMEOUT_MS = 20_000;
  // OSM6 has no running-time frame, so the running time is counted locally from the start frame.
  // Every write is broadcast to all windows over IPC, so keep this coarse (same as manual timing).
  private static readonly RUNNING_TIME_PUSH_MS = 200;

  private messageSubject = new ReplaySubject<string>(MAX_LOG_MESSAGES);
  message = this.messageSubject.asObservable();

  private omegaStateSubject = new BehaviorSubject<ConnectionState>(ConnectionState.DISCONNECTED);
  omegaState = this.omegaStateSubject.asObservable();

  private serialActiveSubject = new BehaviorSubject<boolean>(false);
  serialActive = this.serialActiveSubject.asObservable();

  serialStatus!: Observable<SerialConnectionStatus>;

  currentHeat!: Observable<CurrentHeatModel>;
  state!: Observable<State>;

  private settingsSubject = new BehaviorSubject<OmegaLivetimingSettingsImpl>(new OmegaLivetimingSettingsImpl());
  settings = this.settingsSubject.asObservable();

  private pingSubject = new Subject<void>();
  private pendingPart1: OSM6Part1Frame | null = null;
  private pendingFinishAfterPart2 = false;
  private unt4PendingStart = false;
  private unt4ActiveEvent: number | null = null;
  private settingsLoadPromise: Promise<OmegaLivetimingSettingsImpl> | null = null;

  /** OSM6 running clock: receipt time of the start frame (performance.now()), null when stopped. */
  private clockStartedAt: number | null = null;
  private clockSubscription?: Subscription;
  /** Clock source; replaced in tests. */
  now = () => performance.now();

  private serialStatusSubscription: Subscription;
  private serialMessageSubscription: Subscription;

  constructor(
    private electronService: ElectronService,
    private importService: ImportService,
    private serialComService: SerialComService,
    private timingStateService: TimingStateService,
    private ngZone: NgZone
  ) {
    this.serialStatus = this.serialComService.status;
    this.currentHeat = this.timingStateService.currentHeat;
    this.state = this.timingStateService.state;
    this.setupTimeoutCheck();
    this.initializeSettingsListeners();
    void this.loadSettings();
    this.serialStatusSubscription = this.serialComService.status.subscribe(status => {
      this.ngZone.run(() => {
        this.serialActiveSubject.next(status.isListening);
        if (status.error) {
          this.omegaStateSubject.next(ConnectionState.ERROR);
        } else if (!status.isListening) {
          this.omegaStateSubject.next(ConnectionState.DISCONNECTED);
        }
      });
    });

    this.serialMessageSubscription = this.serialComService.messages.subscribe(message => {
      // Serial frames reach every window, but only the main window times; display windows get the heat from it.
      if (this.electronService.isElectron && isDisplayWindow()) {
        return;
      }
      this.processSerialMessage(message);
    });
  }

  async listPorts(): Promise<SerialPortInfo[]> {
    return this.serialComService.listPorts();
  }

  async startListening(config: SerialPortConfig) {
    const result = await this.serialComService.startListening(config);
    if (!result.success && result.error) {
      this.messageSubject.next(`Serial start failed: ${result.error}`);
    }
    return result;
  }

  async stopListening() {
    const result = await this.serialComService.stopListening();
    if (!result.success && result.error) {
      this.messageSubject.next(`Serial stop failed: ${result.error}`);
    }
    return result;
  }

  async loadSettings(): Promise<OmegaLivetimingSettingsImpl> {
    if (!this.settingsLoadPromise) {
      this.settingsLoadPromise = this.fetchSettingsFromPersistence();
    }

    return this.settingsLoadPromise;
  }

  async saveSettings(settings: Partial<OmegaLivetimingSettings>): Promise<boolean> {
    const nextSettings = this.normalizeSettings({...this.settingsSubject.value, ...settings});
    this.settingsSubject.next(nextSettings);

    const ipcRenderer = this.getIpcRenderer();
    if (!ipcRenderer) {
      return true;
    }

    try {
      const result = await ipcRenderer.invoke('omega:set-settings', nextSettings);
      if (result?.success && result.settings) {
        this.settingsSubject.next(this.normalizeSettings(result.settings));
        return true;
      }
    } catch (error) {
      console.error('[OmegaService] Failed to persist omega settings:', error);
    }

    return false;
  }

  getSettings(): OmegaLivetimingSettingsImpl {
    return new OmegaLivetimingSettingsImpl(this.settingsSubject.value);
  }

  getLapIntervalMeters(): number {
    return this.settingsSubject.value.lapIntervalMeters;
  }

  setLapIntervalMeters(value: number) {
    const normalized = Number.isFinite(value) && value > 0 ? Math.floor(value) : 100;
    void this.saveSettings({lapIntervalMeters: normalized});
    this.messageSubject.next(`OMEGA: lap interval set to ${normalized}m`);
  }

  getParserMode(): OmegaParserMode {
    return this.settingsSubject.value.parserMode;
  }

  setParserMode(mode: OmegaParserMode) {
    void this.saveSettings({parserMode: mode});
    this.pendingPart1 = null;
    this.pendingFinishAfterPart2 = false;
    this.unt4PendingStart = false;
    this.unt4ActiveEvent = null;
    this.stopRunningClock();
    this.messageSubject.next(`OMEGA: parser mode set to ${mode}`);
  }

  setCurrentHeat(runningHeat: CurrentHeatModel) {
    this.timingStateService.setCurrentHeat(runningHeat);
  }

  setState(state: State) {
    this.timingStateService.setState(state);
  }

  private processSerialMessage(message: SerialMessage) {
    const bytes = Array.isArray(message.bytes) ? message.bytes : [];
    this.messageSubject.next(`[DEBUG] processSerialMessage: received ${bytes.length} bytes, byteLength=${message.byteLength}`);
    if (bytes.length === 0) {
      return;
    }

    this.receivePing();

    if (this.settingsSubject.value.parserMode === 'UNT4') {
      this.processUnt4Message(message, bytes);
      return;
    }

    this.processOsm6Message(message, bytes);
  }

  private processOsm6Message(message: SerialMessage, bytes: number[]) {

    const frame = this.decodeFrame(bytes);
    if (!frame) {
      if (this.shouldFinishOnBlankPart2(bytes)) {
        this.messageSubject.next('OMEGA: blank finish payload received, finishing heat');
        this.finishHeat();
        this.pendingPart1 = null;
        this.pendingFinishAfterPart2 = false;
        return;
      }

      this.messageSubject.next(`OMEGA: Unparsed frame (${message.byteLength} bytes)`);
      return;
    }

    switch (frame.kind) {
      case 'heartbeat':
        this.messageSubject.next('OMEGA: heartbeat');
        break;
      case 'part1':
        this.pendingPart1 = frame.frame;
        this.pendingFinishAfterPart2 = this.isFinishFrame(frame.frame);

        if (frame.frame.messageType === '0') {
          this.messageSubject.next('OMEGA: ready signal received, finishing previous heat first');
          this.finishHeat();
          this.pendingFinishAfterPart2 = false;

          // a new heat is up: drop the frozen running time of the previous one
          const current = this.timingStateService.currentHeatValue;
          if (current.event !== frame.frame.event || current.heat !== frame.frame.heat) {
            this.timingStateService.mutateCurrentHeat(heat => heat.runningTime = -1);
          }
        }

        this.applyHeatMetadata(frame.frame);
        this.messageSubject.next(`OMEGA: heat ${frame.frame.event}/${frame.frame.heat} (${frame.frame.messageType}/${frame.frame.timeKind})`);

        if (this.isStartFrame(frame.frame)) {
          this.beginHeat();
        }
        break;
      case 'part2':
        this.handlePart2Frame(frame.frame);
        break;
    }
  }

  private processUnt4Message(message: SerialMessage, bytes: number[]) {
    const frame = this.decodeUnt4Frame(bytes);
    if (!frame) {
      this.messageSubject.next(`UNT4: Unparsed frame (${message.byteLength} bytes)`);
      return;
    }

    switch (frame.kind) {
      case 'set': {
        const currentHeat = this.timingStateService.currentHeatValue;
        const hasCurrentEvent = currentHeat.event > 0;
        const isNewEvent = hasCurrentEvent && currentHeat.event !== frame.event;

        if (isNewEvent) {
          this.messageSubject.next(`UNT4: new event ${frame.event} detected, finishing previous heat`);
          this.finishHeat();
        }

        this.timingStateService.mutateCurrentHeat(heat => {
          if (heat.event !== frame.event || heat.heat !== frame.heat) this.clearNames(heat);
          heat.event = frame.event;
          heat.heat = frame.heat;
          heat.runningTime = -1;
        });
        this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);

        this.unt4ActiveEvent = frame.event;
        this.unt4PendingStart = true;
        this.messageSubject.next(`UNT4: set event/heat to ${frame.event}/${frame.heat}`);
        break;
      }
      case 'rolling': {
        this.timingStateService.mutateCurrentHeat(heat => {
          heat.runningTime = frame.runningTime;
        });

        if (this.unt4PendingStart && this.unt4ActiveEvent !== null) {
          this.messageSubject.next(`UNT4: first rolling frame for event ${this.unt4ActiveEvent}, starting heat`);
          this.beginHeat();
          this.unt4PendingStart = false;
        }

        this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
        break;
      }
      case 'split': {
        const competitor = this.timingStateService.getOrCreateCompetitor(frame.lane);
        const lap = competitor.lap + 1;
        const meters = lap * this.settingsSubject.value.lapIntervalMeters;

        competitor.lap = lap;
        competitor.lapM = meters;
        competitor.splits.set(meters, frame.time);

        this.importService.laneTime(frame.lane, frame.time, meters, false, this.shownHeat());
        this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
        this.messageSubject.next(`UNT4: lane ${frame.lane}, lap ${lap}, time ${frame.time}`);
        break;
      }
    }
  }

  private decodeUnt4Frame(bytes: number[]): UNT4Frame | null {
    if (bytes.length < 3 || bytes[0] !== 0x01 || bytes[bytes.length - 1] !== 0x04) {
      return null;
    }

    if (bytes[1] === 0x08) {
      const payload = this.cleanUnt4Payload(this.bytesToText(bytes.slice(2, bytes.length - 1)));
      const numbers = payload.match(/\d+/g) ?? [];
      if (numbers.length < 2) {
        return null;
      }

      const event = Number(numbers[numbers.length - 2]);
      const heat = Number(numbers[numbers.length - 1]);
      if (!Number.isFinite(event) || !Number.isFinite(heat)) {
        return null;
      }

      return {kind: 'set', event, heat};
    }

    if (bytes[1] !== 0x14 || bytes.length < 8) {
      return null;
    }

    const frameType = String.fromCharCode(bytes[2]);
    const firstStxIndex = bytes.indexOf(0x02);
    const secondStxIndex = firstStxIndex >= 0 ? bytes.indexOf(0x02, firstStxIndex + 1) : -1;
    if (secondStxIndex < 0) {
      return null;
    }

    const payload = this.cleanUnt4Payload(this.bytesToText(bytes.slice(secondStxIndex + 1, bytes.length - 1)));
    const tokens = payload
      .replace(',', '.')
      .match(/-?\d+(?:\.\d+)?/g) ?? [];

    if (frameType === 'R') {
      if (tokens.length === 0) {
        return null;
      }
      const runningTime = this.parseOsm6Time(tokens[tokens.length - 1]);
      if (!Number.isFinite(runningTime)) {
        return null;
      }
      return {kind: 'rolling', runningTime};
    }

    if (frameType === 'S') {
      if (tokens.length < 2) {
        return null;
      }

      const lane = Number(tokens[0]);
      const time = this.parseOsm6Time(tokens[tokens.length - 1]);
      if (!Number.isFinite(lane) || !Number.isFinite(time)) {
        return null;
      }

      return {kind: 'split', lane, time};
    }

    return null;
  }

  private cleanUnt4Payload(text: string): string {
    return text
      .replace(/[\u0001\u0002\u0004\u0008\u0014]/g, '')
      .replace(/¬/g, ' ')
      .trim();
  }

  private handlePart2Frame(frame: OSM6Part2Frame) {
    const part1 = this.pendingPart1;
    if (!part1) {
      this.messageSubject.next(`OMEGA: lane ${frame.lane} time without pending header`);
      return;
    }

    if (this.isStartFrame(part1)) {
      this.messageSubject.next(`OMEGA: ignored start time-of-day payload (${frame.time})`);
      this.pendingPart1 = null;
      return;
    }

    this.applyHeatMetadata(part1);

    const competitor = this.timingStateService.getOrCreateCompetitor(frame.lane);

    // Splits are keyed by metres, like ALGE and manual timing.
    const meters = frame.lap * this.settingsSubject.value.lapIntervalMeters;

    // OMEGA can repeat the same lane/lap line; keep only the first received value.
    if (competitor.splits.has(meters)) {
      this.messageSubject.next(`OMEGA: duplicate ignored lane ${frame.lane}, lap ${frame.lap}, time ${frame.time}`);
      this.pendingPart1 = null;

      if (this.pendingFinishAfterPart2) {
        this.finishHeat();
        this.pendingFinishAfterPart2 = false;
      }
      return;
    }

    competitor.lap = frame.lap;
    competitor.splits.set(meters, frame.time);

    const done = part1.timeKind === 'A';
    competitor.lapM = meters;
    this.messageSubject.next(`[DEBUG] calculated meters: lap=${frame.lap} * interval=${this.settingsSubject.value.lapIntervalMeters}m = ${meters}m`);
    this.importService.laneTime(frame.lane, frame.time, meters, done, this.shownHeat());
    this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
    this.messageSubject.next(`OMEGA: lane ${frame.lane}, lap ${frame.lap}, time ${frame.time}${done ? ' (final)' : ''}`);
    this.pendingPart1 = null;

    if (this.pendingFinishAfterPart2) {
      this.finishHeat();
      this.pendingFinishAfterPart2 = false;
    }
  }

  private shouldFinishOnBlankPart2(bytes: number[]): boolean {
    const part1 = this.pendingPart1;
    if (!part1 || !this.isFinishFrame(part1)) {
      return false;
    }

    const rawText = this.bytesToText(bytes);
    const strippedText = rawText.replace(/[\u0001\u0002\u0004\u0008\u000a\u000d\u0010\u0012\u0014]/g, '');
    const isBlank = strippedText.trim().length === 0;
    this.messageSubject.next(`[DEBUG] blank finish check: raw=${JSON.stringify(rawText)} stripped=${JSON.stringify(strippedText)} blank=${isBlank}`);
    return isBlank;
  }

  private applyHeatMetadata(frame: OSM6Part1Frame) {
    this.timingStateService.mutateCurrentHeat(heat => {
      if (heat.event !== frame.event || heat.heat !== frame.heat) this.clearNames(heat);
      heat.event = frame.event;
      heat.heat = frame.heat;
      if (frame.lapNumber > 0) {
        heat.laps = frame.lapNumber;
      }
    });
  }

  /** Event and heat of the last frame. Right even if the start frame got lost. */
  private shownHeat() {
    const {event, heat} = this.timingStateService.currentHeatValue;
    return {event, heat};
  }

  private beginHeat() {
    this.messageSubject.next('OMEGA: start signal received, resetting heat times');
    this.pendingFinishAfterPart2 = false;
    this.timingStateService.setState(State.RUNNING);
    this.clearNames(this.timingStateService.currentHeatValue);
    this.timingStateService.currentHeatValue.competitors.forEach(competitor => {
      competitor.splits = new Map<number, number>();
      competitor.lap = 0;
      competitor.lapM = 0;
    });
    // UNT4 sends its own running time (rolling frames)
    if (this.settingsSubject.value.parserMode === 'OSM6') {
      this.startRunningClock();
    }
    this.timingStateService.emitHeatStarted('omega');
    this.importService.startHeat(this.timingStateService.currentHeatValue.event, this.timingStateService.currentHeatValue.heat);
    this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
  }

  private finishHeat() {
    if (this.timingStateService.stateValue === State.READY) {
      return;
    }

    // freeze the running time at the finish signal; it stays visible until the next heat
    if (this.clockStartedAt !== null) {
      const elapsed = this.runningClockTime();
      this.stopRunningClock();
      this.timingStateService.mutateCurrentHeat(heat => heat.runningTime = elapsed);
    }

    // Snapshot first: below, the splits are cleared.
    this.timingStateService.emitHeatFinished('omega');
    this.timingStateService.setState(State.READY);
    this.timingStateService.currentHeatValue.competitors.forEach(competitor => {
      competitor.splits = new Map<number, number>();
      competitor.lap = 0;
      competitor.lapM = 0;
    });
    this.importService.stopHeat(this.timingStateService.currentHeatValue.event, this.timingStateService.currentHeatValue.heat);
    this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
  }

  /**
   * OMEGA sends only event and heat; the names come from the SwimResults start list. Names still in the timing state
   * (from manual timing, ALGE or a restored state) belong to another heat, so they are removed.
   */
  private clearNames(heat: CurrentHeatModel) {
    heat.competitors.forEach(competitor => {
      competitor.first_name = '';
      competitor.last_name = '';
      competitor.team = '';
      competitor.year = undefined;
    });
  }

  private startRunningClock() {
    this.stopRunningClock();
    this.clockStartedAt = this.now();
    this.timingStateService.mutateCurrentHeat(heat => heat.runningTime = 0);
    this.clockSubscription = interval(OmegaService.RUNNING_TIME_PUSH_MS).subscribe(() => {
      this.ngZone.run(() => this.timingStateService.mutateCurrentHeat(heat => heat.runningTime = this.runningClockTime()));
    });
  }

  private stopRunningClock() {
    this.clockSubscription?.unsubscribe();
    this.clockSubscription = undefined;
    this.clockStartedAt = null;
  }

  /** Running time in ALGE units (1/10000 s). */
  private runningClockTime(): number {
    return this.clockStartedAt === null ? -1 : millisecondsToAlgeTime(this.now() - this.clockStartedAt);
  }

  private isStartFrame(frame: OSM6Part1Frame): boolean {
    return frame.timeKind === 'S';
  }

  private isFinishFrame(frame: OSM6Part1Frame): boolean {
    return frame.messageType === '1';
  }

  private decodeFrame(bytes: number[]): OSM6Frame | null {
    const hexDump = bytes.map(b => '0x' + b.toString(16).padStart(2, '0')).join(' ');
    this.messageSubject.next(`[DEBUG] Raw bytes (${bytes.length}): ${hexDump}`);

    if (this.isHeartbeatFrame(bytes)) {
      this.messageSubject.next(`[DEBUG] Identified as heartbeat frame`);
      return {kind: 'heartbeat'};
    }

    // Check frame boundaries
    if (bytes.length < 4) {
      this.messageSubject.next(`[DEBUG] Frame too short (${bytes.length} < 4)`);
      return null;
    }
    if (bytes[0] !== 0x01) {
      this.messageSubject.next(`[DEBUG] Missing SOH at start (got 0x${bytes[0].toString(16).padStart(2, '0')})`);
      return null;
    }
    if (bytes[bytes.length - 1] !== 0x04) {
      this.messageSubject.next(`[DEBUG] Missing EOT at end (got 0x${bytes[bytes.length - 1].toString(16).padStart(2, '0')})`);
      return null;
    }

    const rawText = this.bytesToText(bytes);
    this.messageSubject.next(`[DEBUG] Raw text: ${JSON.stringify(rawText)}`);

    // Keep ASCII spaces because OSM6 uses fixed-width fields where spaces are meaningful.
    const text = rawText.replace(/[\u0001\u0002\u0004\u0008\u000a\u000d\u0010\u0012\u0014]/g, '');
    this.messageSubject.next(`[DEBUG] After stripping controls: ${JSON.stringify(text)} (len=${text.length})`);

    if (!text) {
      this.messageSubject.next(`[DEBUG] Text empty after stripping`);
      return null;
    }

    const detectedKind = this.detectFrameKind(bytes);
    this.messageSubject.next(`[DEBUG] Detected frame kind=${detectedKind}`);

    if (detectedKind === 'part2') {
      this.messageSubject.next(`[DEBUG] Attempting Part 2 parse`);
      const part2 = this.parsePart2(text);
      return part2 ? {kind: 'part2', frame: part2} : null;
    }

    if (detectedKind === 'part1') {
      this.messageSubject.next(`[DEBUG] Attempting Part 1 parse`);
      const part1 = this.parsePart1(text);
      return part1 ? {kind: 'part1', frame: part1} : null;
    }

    this.messageSubject.next(`[DEBUG] Could not determine frame kind from structure`);
    return null;
  }

  private detectFrameKind(bytes: number[]): 'part1' | 'part2' | null {
    // OSM6 docs: Part1 = [SOH][STX][HOME]... [EOT], Part2 = [SOH][STX][HOME][LF]... [STX]... [EOT]
    // Future-proof decision: classify by control-byte structure, never by payload characters like ':'.
    const firstStxIndex = bytes.indexOf(0x02);
    const secondStxIndex = firstStxIndex >= 0 ? bytes.indexOf(0x02, firstStxIndex + 1) : -1;
    const homeIndex = firstStxIndex >= 0 ? bytes.indexOf(0x08, firstStxIndex + 1) : -1;

    if (firstStxIndex < 0 || homeIndex < 0) {
      this.messageSubject.next(`[DEBUG] detectFrameKind: missing STX/HOME (firstSTX=${firstStxIndex}, HOME=${homeIndex})`);
      return null;
    }

    if (secondStxIndex >= 0) {
      const marker = homeIndex + 1 < bytes.length ? bytes[homeIndex + 1] : -1;
      const hasPart2LfMarker = marker === 0x10 || marker === 0x0A;
      this.messageSubject.next(
        `[DEBUG] detectFrameKind: second STX at ${secondStxIndex}, marker after HOME=0x${marker.toString(16).padStart(2, '0')}, hasPart2LfMarker=${hasPart2LfMarker}`
      );
      return 'part2';
    }

    this.messageSubject.next(`[DEBUG] detectFrameKind: only one STX -> part1`);
    return 'part1';
  }

  private parsePart1(text: string): OSM6Part1Frame | null {
    const normalized = text.slice(0, 14);
    this.messageSubject.next(`[DEBUG] Part1: normalized=${JSON.stringify(normalized)} (len=${normalized.length})`);

    if (normalized.length < 14) {
      this.messageSubject.next(`[DEBUG] Part1: too short (${normalized.length} < 14)`);
      return null;
    }

    const messageType = normalized.charAt(0);
    const timeKind = normalized.charAt(1);
    const timeType = normalized.charAt(2);
    const eventStr = normalized.slice(7, 10);
    const heatStr = normalized.slice(10, 12);
    const lapNumberStr = normalized.slice(5, 7);
    const rankStr = normalized.slice(12, 14);

    const event = Number(eventStr);
    const heat = Number(heatStr);
    const lapNumber = Number(lapNumberStr);
    const rank = Number(rankStr);

    this.messageSubject.next(
      `[DEBUG] Part1 parsed: type='${messageType}' kind='${timeKind}' ttype='${timeType}' ` +
      `event=${event}('${eventStr}') heat=${heat}('${heatStr}') ` +
      `lap=${lapNumber}('${lapNumberStr}') rank=${rank}('${rankStr}')`
    );

    return {
      messageType,
      timeKind,
      timeType,
      event,
      heat,
      lapNumber,
      rank
    };
  }

  private parsePart2(text: string): OSM6Part2Frame | null {
    let laneLength = 1;

    const laneStr = text.charAt(0);
    const lapStr = text.slice(1, 3);
    const timeText = text.slice(3);

    const lane = Number(laneStr);
    const lap = Number(lapStr);
    const time = this.parseOsm6Time(timeText);

    this.messageSubject.next(
      `[DEBUG] Part2: laneLen=${laneLength} lane=${lane}('${laneStr}') lap=${lap}('${lapStr}') ` +
      `timeText='${timeText}' time=${time}`
    );

    if (!Number.isFinite(lane)) {
      this.messageSubject.next(`[DEBUG] Part2: lane not finite (${lane})`);
      return null;
    }
    if (!Number.isFinite(lap)) {
      this.messageSubject.next(`[DEBUG] Part2: lap not finite (${lap})`);
      return null;
    }
    if (!Number.isFinite(time)) {
      this.messageSubject.next(`[DEBUG] Part2: time not finite (${time})`);
      return null;
    }

    return {lane, lap, time};
  }

  private parseOsm6Time(timeText: string): number {
    const trimmed = timeText.trim();
    this.messageSubject.next(`[DEBUG] parseOsm6Time input: '${timeText}' trimmed: '${trimmed}'`);
    if (!trimmed) {
      this.messageSubject.next(`[DEBUG] parseOsm6Time: empty after trim`);
      return NaN;
    }

    const segments = trimmed.split(':');
    this.messageSubject.next(`[DEBUG] parseOsm6Time segments: [${segments.map(s => `'${s}'`).join(', ')}] (count=${segments.length})`);
    if (segments.length < 1 || segments.length > 3) {
      this.messageSubject.next(`[DEBUG] parseOsm6Time: invalid segment count`);
      return NaN;
    }

    let hours = 0;
    let minutes = 0;
    let secondsPart = '';

    if (segments.length === 3) {
      hours = Number(segments[0]);
      minutes = Number(segments[1]);
      secondsPart = segments[2];
    } else if (segments.length === 2) {
      minutes = Number(segments[0]);
      secondsPart = segments[1];
    } else {
      // OSM6 can send second-only values like "43.27".
      secondsPart = segments[0];
    }

    secondsPart = secondsPart.slice(0, 5);

    this.messageSubject.next(`[DEBUG] parseOsm6Time: hh=${hours} mm=${minutes} ss.ms='${secondsPart}'`);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
      this.messageSubject.next(`[DEBUG] parseOsm6Time: hrs/mins not finite`);
      return NaN;
    }

    const [secondsText, fractionText = '0'] = secondsPart.split(/[.,]/);
    const seconds = Number(secondsText);
    if (!Number.isFinite(seconds)) {
      this.messageSubject.next(`[DEBUG] parseOsm6Time: seconds not finite ('${secondsText}')`);
      return NaN;
    }

    const fractionMs = Number(fractionText.padEnd(3, '0').slice(0, 3));
    if (!Number.isFinite(fractionMs)) {
      this.messageSubject.next(`[DEBUG] parseOsm6Time: fraction not finite ('${fractionText}')`);
      return NaN;
    }

    const result = (((hours * 60) + minutes) * 60 + seconds) * 1000 + fractionMs;
    this.messageSubject.next(`[DEBUG] parseOsm6Time result: ${result}ms`);
    return result * 10;
  }

  private initializeSettingsListeners() {
    const ipcRenderer = this.getIpcRenderer();
    if (!ipcRenderer) {
      return;
    }

    ipcRenderer.on('omega-settings:changed', (_event: any, settings: unknown) => {
      this.ngZone.run(() => {
        this.settingsSubject.next(this.normalizeSettings(settings));
      });
    });
  }

  private async fetchSettingsFromPersistence(): Promise<OmegaLivetimingSettingsImpl> {
    const ipcRenderer = this.getIpcRenderer();
    if (!ipcRenderer) {
      return this.settingsSubject.value;
    }

    try {
      const settings = await ipcRenderer.invoke('omega:get-settings');
      const normalized = this.normalizeSettings(settings);
      this.ngZone.run(() => {
        this.settingsSubject.next(normalized);
      });
      return normalized;
    } catch (error) {
      console.warn('[OmegaService] Failed to fetch persisted omega settings:', error);
      return this.settingsSubject.value;
    }
  }

  private normalizeSettings(settings: unknown): OmegaLivetimingSettingsImpl {
    const normalized = new OmegaLivetimingSettingsImpl();

    if (!settings || typeof settings !== 'object') {
      return normalized;
    }

    const typedSettings = settings as Partial<OmegaLivetimingSettings>;

    if (typeof typedSettings.selectedPortPath === 'string') {
      normalized.selectedPortPath = typedSettings.selectedPortPath;
    }

    const baudRate = Number(typedSettings.baudRate);
    if (Number.isFinite(baudRate) && baudRate > 0) {
      normalized.baudRate = Math.floor(baudRate);
    }

    const dataBits = Number(typedSettings.dataBits);
    if ([5, 6, 7, 8].includes(dataBits as 5 | 6 | 7 | 8)) {
      normalized.dataBits = dataBits as 5 | 6 | 7 | 8;
    }

    const stopBits = Number(typedSettings.stopBits);
    if ([1, 2].includes(stopBits as 1 | 2)) {
      normalized.stopBits = stopBits as 1 | 2;
    }

    if (this.isSerialParity(typedSettings.parity)) {
      normalized.parity = typedSettings.parity;
    }

    const lapIntervalMeters = Number(typedSettings.lapIntervalMeters);
    if (Number.isFinite(lapIntervalMeters) && lapIntervalMeters > 0) {
      normalized.lapIntervalMeters = Math.floor(lapIntervalMeters);
    }

    if (this.isOmegaParserMode(typedSettings.parserMode)) {
      normalized.parserMode = typedSettings.parserMode;
    }

    return normalized;
  }

  private getIpcRenderer(): any {
    if (!this.electronService.isElectron || !this.electronService.ipcRenderer) {
      return null;
    }

    return this.electronService.ipcRenderer;
  }

  private isSerialParity(parity: unknown): parity is 'none' | 'even' | 'odd' | 'mark' | 'space' {
    return parity === 'none' || parity === 'even' || parity === 'odd' || parity === 'mark' || parity === 'space';
  }

  private isOmegaParserMode(mode: unknown): mode is OmegaParserMode {
    return mode === 'OSM6' || mode === 'UNT4';
  }

  private isHeartbeatFrame(bytes: number[]): boolean {
    return bytes.length === 7
      && bytes[0] === 0x01
      && bytes[1] === 0x12
      && bytes[2] === 0x39
      && bytes[3] === 0x14
      && bytes[4] === 0x54
      && bytes[5] === 0x50
      && bytes[6] === 0x04;
  }

  private bytesToText(bytes: number[]): string {
    return bytes.map(byte => String.fromCharCode(byte)).join('');
  }

  private receivePing() {
    this.ngZone.run(() => {
      this.omegaStateSubject.next(ConnectionState.CONNECTED);
    });
    this.pingSubject.next();
  }

  private setupTimeoutCheck() {
    this.pingSubject.pipe(
      switchMap(() => timer(OmegaService.OMEGA_TIMEOUT_MS))
    ).subscribe(() => {
      this.ngZone.run(() => {
        this.omegaStateSubject.next(ConnectionState.DISCONNECTED);
      });
    });
  }
}
