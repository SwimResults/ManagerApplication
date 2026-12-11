import {fakeAsync, flush, TestBed, tick} from '@angular/core/testing';
import {NgZone} from '@angular/core';

import {AlgeService} from './alge.service';
import {ImportService} from './import.service';
import {TimingStateService} from './timing-state.service';
import {State} from '../model/state.model';

/** Delay of every IPC hop (renderer → main, main → renderer), in ms. */
const LATENCY = 2;

/** Mirrors the `alge:*` handlers in main.js: store, and on a real change notify every window except the sender. */
class FakeMain {
  windows: FakeIpcRenderer[] = [];
  shared: Record<string, any> = {heat: {}, state: undefined, 'alge-state': undefined, 'udp-active': undefined};
  updates: {from: FakeIpcRenderer; channel: string}[] = [];

  connect(): FakeIpcRenderer {
    const ipc = new FakeIpcRenderer(this);
    this.windows.push(ipc);
    return ipc;
  }

  receive(sender: FakeIpcRenderer, channel: string, data: any) {
    this.updates.push({from: sender, channel});
    const type = ({
      'alge:update-current-heat': 'heat',
      'alge:update-state': 'state',
      'alge:update-alge-state': 'alge-state',
      'alge:update-udp-active': 'udp-active'
    } as Record<string, string>)[channel];
    if (!type || JSON.stringify(this.shared[type]) === JSON.stringify(data)) return;
    this.shared[type] = data;
    this.windows.filter(w => w !== sender).forEach(w => w.deliver(`alge:state-changed:${type}`, data));
  }

  handle(channel: string): any {
    return this.shared[channel.replace('alge:get-', '').replace('current-', '')];
  }
}

/** An ipcRenderer whose messages arrive after LATENCY, in order, as structured clones (like Electron's). */
class FakeIpcRenderer {
  private listeners = new Map<string, ((event: unknown, data: any) => void)[]>();

  constructor(private main: FakeMain) {}

  send(channel: string, data: any) {
    const copy = structuredClone(data);
    setTimeout(() => this.main.receive(this, channel, copy), LATENCY);
  }

  invoke(channel: string): Promise<any> {
    return new Promise(resolve => setTimeout(() => {
      const value = structuredClone(this.main.handle(channel));
      setTimeout(() => resolve(value), LATENCY);
    }, LATENCY));
  }

  on(channel: string, listener: (event: unknown, data: any) => void) {
    this.listeners.set(channel, [...(this.listeners.get(channel) ?? []), listener]);
  }

  deliver(channel: string, data: any) {
    const copy = structuredClone(data);
    setTimeout(() => (this.listeners.get(channel) ?? []).forEach(l => l({}, copy)), LATENCY);
  }
}

interface AppWindow {
  timing: TimingStateService;
  alge: AlgeService;
  ipc: FakeIpcRenderer;
}

describe('AlgeService IPC sync between windows', () => {
  let main: FakeMain;
  let mainWindow: AppWindow;
  let displayWindow: AppWindow;

  function openWindow(primary: boolean): AppWindow {
    const timing = new TimingStateService();
    const alge = new AlgeService(
      jasmine.createSpyObj('ImportService', ['startHeat', 'laneTime', 'stopHeat']) as ImportService,
      timing,
      TestBed.inject(NgZone)
    );
    const ipc = main.connect();
    alge.connectIpc(ipc, primary);
    return {timing, alge, ipc};
  }

  /** What OmegaService does for a lane time: write the split into the heat and emit it. */
  function laneTime(window: AppWindow, lane: number, meters: number, time: number) {
    const competitor = window.timing.getOrCreateCompetitor(lane);
    competitor.splits.set(meters, time);
    competitor.lapM = meters;
    window.timing.setCurrentHeat(window.timing.currentHeatValue);
  }

  /** What the OSM6 running clock does every 200 ms. */
  function clock(window: AppWindow, time: number) {
    window.timing.mutateCurrentHeat(heat => heat.runningTime = time);
  }

  const splitsOf = (timing: TimingStateService) =>
    [...timing.currentHeatValue.competitors.values()]
      .flatMap(c => [...c.splits.entries()].map(([m, t]) => `${c.lane}:${m}=${t}`))
      .sort();

  beforeEach(() => {
    TestBed.configureTestingModule({});
    main = new FakeMain();
  });

  it('keeps every lane time when finishes and clock ticks arrive close together', fakeAsync(() => {
    mainWindow = openWindow(true);
    displayWindow = openWindow(false);
    tick(50);

    mainWindow.timing.setState(State.RUNNING);
    clock(mainWindow, 0);
    tick(1);

    // eight lanes finish within a few ms of each other while the running clock keeps ticking
    const expected: string[] = [];
    for (let lane = 1; lane <= 8; lane++) {
      const time = 300_000 + lane * 100;
      laneTime(mainWindow, lane, 50, time);
      expected.push(`${lane}:50=${time}`);
      tick(1);
      clock(mainWindow, 300_000 + lane * 150);
      tick(lane % 2 ? 1 : 3);
    }
    tick(100);

    expected.sort();
    expect(splitsOf(mainWindow.timing)).toEqual(expected);
    expect(splitsOf(displayWindow.timing)).toEqual(expected);
    const shared = main.shared['heat'].competitors.flatMap((c: any) => c.splits.map(([m, t]: number[]) => `${c.lane}:${m}=${t}`)).sort();
    expect(shared).toEqual(expected);
    flush();
  }));

  it('only the main window writes timing state to the main process', fakeAsync(() => {
    mainWindow = openWindow(true);
    displayWindow = openWindow(false);
    tick(50);

    mainWindow.timing.setState(State.RUNNING);
    laneTime(mainWindow, 1, 50, 300_100);
    displayWindow.alge.setUdpActive(true);
    tick(100);

    expect(main.updates.some(u => u.from === displayWindow.ipc)).toBeFalse();
    expect(displayWindow.timing.stateValue).toBe(State.RUNNING);
    expect(splitsOf(displayWindow.timing)).toEqual(['1:50=300100']);
    flush();
  }));

  it('a display window opened later starts with the current heat', fakeAsync(() => {
    mainWindow = openWindow(true);
    tick(10);
    mainWindow.timing.setState(State.RUNNING);
    laneTime(mainWindow, 4, 50, 301_000);
    tick(20);

    displayWindow = openWindow(false);
    tick(50);

    expect(splitsOf(displayWindow.timing)).toEqual(['4:50=301000']);
    expect(displayWindow.timing.stateValue).toBe(State.RUNNING);
    flush();
  }));

  it('the main window does not overwrite fresh timing with an older heat from its startup read', fakeAsync(() => {
    main.shared['heat'] = {event: 9, heat: 9, competitors: []};
    mainWindow = openWindow(true);
    laneTime(mainWindow, 2, 50, 302_000);
    tick(50);

    expect(splitsOf(mainWindow.timing)).toEqual(['2:50=302000']);
    flush();
  }));
});
