import {Injectable, NgZone} from '@angular/core';
import {BehaviorSubject, Observable, ReplaySubject, Subject, switchMap, timer} from 'rxjs';
import {Competitor, CurrentHeatModel} from '../model/current-heat.model';
import {ConnectionState, State} from '../model/state.model';
import {ImportService} from './import.service';
import {TimingStateService} from './timing-state.service';
import {MAX_LOG_MESSAGES} from '../function/live-timing.functions';
import {isDisplayWindow} from '../../display/functions/display-window.functions';

@Injectable({
  providedIn: 'root'
})
export class AlgeService {
  private messageSubject = new ReplaySubject<string>(MAX_LOG_MESSAGES);
  public message = this.messageSubject.asObservable();

  private udpActiveSubject = new ReplaySubject<boolean>(1);
  public udpActive = this.udpActiveSubject.asObservable();

  public currentHeat: Observable<CurrentHeatModel>;

  public state: Observable<State>;

  private algeStateSubject = new BehaviorSubject<ConnectionState>(ConnectionState.DISCONNECTED);
  public algeState = this.algeStateSubject.asObservable();

  private pingSubject = new Subject<void>();

  constructor(
    private importService: ImportService,
    private timingStateService: TimingStateService,
    private ngZone: NgZone
  ) {
    this.currentHeat = this.timingStateService.currentHeat;
    this.state = this.timingStateService.state;
    this.setupTimeoutCheck();
    if (this.isElectron()) {
      const ipcRenderer = this.getIpcRenderer();
      if (ipcRenderer) {
        this.connectIpc(ipcRenderer, !isDisplayWindow());
      }
    }
  }

  sendMessage(msg: string) {
    this.messageSubject.next(msg);
  }

  processUdpMessage(msg: string) {
    this.receivePing();

    msg = msg.replaceAll("\r", "")
    let fields = msg.split("\t");

    let shouldEmitHeat = false; // Track if we need to emit the heat update

    switch (fields[0]) {
      case "Time":
        if (fields[2] === "RunningTime") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.runningTime = Number(fields[3]);
          });
          if (this.timingStateService.stateValue != State.RUNNING && +fields[3] >= 0) {
            this.ngZone.run(() => {
              this.timingStateService.setState(State.RUNNING);
            });
            this.timingStateService.currentHeatValue.competitors.forEach(c => {c.splits = new Map<number, number>(); c.lapM = 0;})
            this.timingStateService.emitHeatStarted('alge');

            this.importService.startHeat(this.timingStateService.currentHeatValue.event, this.timingStateService.currentHeatValue.heat);
            shouldEmitHeat = true;
          }
          if (+fields[3] <= -1) {
            this.ngZone.run(() => {
              this.timingStateService.setState(State.NOT_RUNNING);
            });
          }
          shouldEmitHeat = true;
        }

        if (fields[2] === "Ready" && this.timingStateService.stateValue != State.READY) {
          // Snapshot first: below, names and splits of all competitors are cleared.
          this.timingStateService.emitHeatFinished('alge');
          this.ngZone.run(() => {
            this.timingStateService.setState(State.READY);
          });
          this.timingStateService.currentHeatValue.competitors.forEach(c => {c.first_name = ""; c.last_name = ""; c.team = ""; c.lap = 0; c.lapM = 0; c.splits = new Map<number, number>();})

          // the heat that was started: ALGE may already have announced the next one
          this.importService.stopHeat();
          shouldEmitHeat = true;
        }

        if (fields[2] === "LaneTime" && +fields[3] > 0) {
          let lane = Number(fields[1]);
          let c = this.getOrCreateCompetitor(lane);
          c.lap = Number(fields[7]);
          c.lapM = Number(fields[9].split(".")[0]);
          c.splits.set(c.lapM, Number(fields[3]));

          this.importService.laneTime(lane, Number(fields[3]), c.lapM, c.lap === this.timingStateService.currentHeatValue.laps);
          shouldEmitHeat = true;
        }
        break;
      case "Event":
        if (fields[1] === "EventName") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.event = Number(fields[2]);
          });
          shouldEmitHeat = true;
        }
        if (fields[1] === "Discipline") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.style = fields[2];
          });
          shouldEmitHeat = true;
        }
        break;
      case "Heat":
        if (fields[1] === "HeatNumber") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.heat = Number(fields[2]);
          });
          shouldEmitHeat = true;
        }
        if (fields[1] === "DistanceM") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.distance = Number(fields[2]);
          });
          shouldEmitHeat = true;
        }
        if (fields[1] === "Laps") {
          this.timingStateService.mutateCurrentHeat(heat => {
            heat.laps = Number(fields[2]);
          });
          shouldEmitHeat = true;
        }
        break;
      case "Meet":
        break;
      case "Competitor":
          let lane = Number(fields[1]);
          let c = this.getOrCreateCompetitor(lane);
          switch (fields[2]) {
            case "FirstName":
              c.first_name = fields[3];
              shouldEmitHeat = true;
              break
            case "LastName":
              c.last_name = fields[3];
              shouldEmitHeat = true;
              break
            case "TeamName":
              if (fields[3].length > 0) {
                c.team = fields[3];
                shouldEmitHeat = true;
              }
              break
            case "ClubName":
              if (fields[3].length > 0) {
                c.team = fields[3];
                shouldEmitHeat = true;
              }
              break
          }
        break;

    }

    // Emit the heat update after all modifications to trigger change detection
    if (shouldEmitHeat) {
      this.ngZone.run(() => {
        this.timingStateService.setCurrentHeat(this.timingStateService.currentHeatValue);
      });
    }
  }

  getOrCreateCompetitor(lane: number): Competitor {
    return this.timingStateService.getOrCreateCompetitor(lane);
  }

  receivePing() {
    this.ngZone.run(() => {
      this.algeStateSubject.next(ConnectionState.CONNECTED);
    });
    this.pingSubject.next();
  }

  setUdpActive(active: boolean) {
    this.ngZone.run(() => {
      this.udpActiveSubject.next(active);
    });
  }

  setCurrentHeat(runningHeat: CurrentHeatModel) {
    this.ngZone.run(() => {
      this.timingStateService.setCurrentHeat(runningHeat);
    });
  }

  private setupTimeoutCheck() {
    this.pingSubject.pipe(
      // Reset the timer on every ping
      switchMap(() => timer(1000)) // 1 second timeout
    ).subscribe(() => {
      // No ping received for 1 second
      this.ngZone.run(() => {
        this.algeStateSubject.next(ConnectionState.DISCONNECTED);
      });
    });
  }

  // IPC synchronisation of the timing state between windows (see docs/ipc-communication.md).
  // One writer: the main window parses the timing data and sends every change to the main process, which passes it
  // on to the other windows. Display windows only take it. If a display window wrote too, an older copy of the heat
  // (it is always one IPC round trip behind) could overwrite lane times that had just arrived.

  /**
   * Connects this window's timing state to the main process. `primary`: this window does the timing (the main
   * window); otherwise it is a display window that only follows.
   */
  connectIpc(ipcRenderer: any, primary: boolean) {
    if (primary) {
      // After a reload, first pick up what main still has (unless timing data arrives in the meantime), then start
      // writing. Writing first would replace main's heat with this window's empty one before the read.
      void this.fetchInitialStateFromMain(ipcRenderer, true).finally(() => this.writeToMain(ipcRenderer));
      return;
    }

    // Main sends each change with its value, in order; taking the value directly (instead of reading it back with
    // alge:get-*) keeps a later answer from replacing a newer heat.
    ipcRenderer.on('alge:state-changed:heat', (_event: any, heat: any) => {
      this.receivedFromMain = true;
      this.ngZone.run(() => this.timingStateService.setCurrentHeat(this.deserializeHeat(heat ?? {})));
    });
    ipcRenderer.on('alge:state-changed:state', (_event: any, state: any) => {
      this.receivedFromMain = true;
      this.ngZone.run(() => this.timingStateService.setState(state));
    });
    ipcRenderer.on('alge:state-changed:alge-state', (_event: any, algeState: any) => {
      this.ngZone.run(() => this.algeStateSubject.next(algeState));
    });
    ipcRenderer.on('alge:state-changed:udp-active', (_event: any, active: any) => {
      this.ngZone.run(() => this.udpActiveSubject.next(active));
    });

    // a newly opened display window shows the current state at once
    void this.fetchInitialStateFromMain(ipcRenderer, false);
  }

  /** Main window: send every change of the timing state to the main process. */
  private writeToMain(ipcRenderer: any) {
    this.currentHeat.subscribe(heat => {
      this.sendStateUpdateToMain('alge:update-current-heat', this.serializeHeat(heat), ipcRenderer);
    });
    this.state.subscribe(state => {
      this.sendStateUpdateToMain('alge:update-state', state, ipcRenderer);
    });
    this.algeState.subscribe(algeState => {
      this.sendStateUpdateToMain('alge:update-alge-state', algeState, ipcRenderer);
    });
    this.udpActive.subscribe(active => {
      this.sendStateUpdateToMain('alge:update-udp-active', active, ipcRenderer);
    });
  }

  /** Set once a display window got a change from main; its startup read is older then and is dropped. */
  private receivedFromMain = false;

  private async fetchInitialStateFromMain(ipcRenderer: any, primary: boolean) {
    const heatBefore = this.timingStateService.currentHeatValue;
    const stateBefore = this.timingStateService.stateValue;
    try {
      const [initialHeat, initialState, initialAlgeState, initialUdpActive] = await Promise.all([
        ipcRenderer.invoke('alge:get-current-heat'),
        ipcRenderer.invoke('alge:get-state'),
        ipcRenderer.invoke('alge:get-alge-state'),
        ipcRenderer.invoke('alge:get-udp-active')
      ]);

      // Primary: only if no timing data has changed the heat or state since the read started.
      // Display window: only if no newer change has arrived from main in the meantime.
      const untouched = primary
        ? this.timingStateService.currentHeatValue === heatBefore
          && this.isEmptyHeat(heatBefore)
          && this.timingStateService.stateValue === stateBefore
        : !this.receivedFromMain;
      if (!untouched) {
        return;
      }

      this.ngZone.run(() => {
        if (initialHeat && Object.keys(initialHeat).length > 0) {
          this.timingStateService.setCurrentHeat(this.deserializeHeat(initialHeat));
        }
        if (initialState) {
          this.timingStateService.setState(initialState);
        }
        if (!primary && initialAlgeState) {
          this.algeStateSubject.next(initialAlgeState);
        }
        if (!primary && initialUdpActive !== undefined) {
          this.udpActiveSubject.next(initialUdpActive);
        }
      });
    } catch (error) {
      console.warn('[AlgeService] Error fetching initial state:', error);
    }
  }

  private isEmptyHeat(heat: CurrentHeatModel): boolean {
    return !heat.event && !heat.heat && heat.competitors.size === 0 && heat.runningTime < 0;
  }

  private isElectron(): boolean {
    return !!(window && (window as any).process && (window as any).process.type);
  }

  private getIpcRenderer(): any {
    try {
      if (this.isElectron()) {
        return (window as any).require('electron').ipcRenderer;
      }
    } catch (error) {
      console.warn('[AlgeService] Could not get ipcRenderer:', error);
    }
    return null;
  }

  private sendStateUpdateToMain(channel: string, data: any, ipcRenderer: any) {
    if (!ipcRenderer) {
      return;
    }
    try {
      ipcRenderer.send(channel, data);
    } catch (error) {
      console.error('[AlgeService] Error sending state update:', error);
    }
  }

  private serializeHeat(heat: CurrentHeatModel): any {
    return {
      event: heat.event,
      heat: heat.heat,
      distance: heat.distance,
      laps: heat.laps,
      style: heat.style,
      runningTime: heat.runningTime,
      competitors: Array.from(heat.competitors.entries()).map(([lane, competitor]) => ({
        lane,
        first_name: competitor.first_name,
        last_name: competitor.last_name,
        team: competitor.team,
        lap: competitor.lap,
        lapM: competitor.lapM,
        year: competitor.year,
        splits: Array.from(competitor.splits.entries())
      }))
    };
  }

  private deserializeHeat(data: any): CurrentHeatModel {
    const competitors = new Map<number, Competitor>();

    if (data.competitors && Array.isArray(data.competitors)) {
      data.competitors.forEach((comp: any) => {
        const splits = new Map<number, number>(comp.splits || []);
        competitors.set(comp.lane, {
          lane: comp.lane,
          first_name: comp.first_name,
          last_name: comp.last_name,
          team: comp.team,
          lap: comp.lap,
          lapM: comp.lapM,
          year: comp.year,
          splits: splits
        } as Competitor);
      });
    }

    return {
      event: data.event,
      heat: data.heat,
      distance: data.distance,
      laps: data.laps,
      style: data.style,
      runningTime: data.runningTime,
      competitors: competitors
    } as CurrentHeatModel;
  }
}


