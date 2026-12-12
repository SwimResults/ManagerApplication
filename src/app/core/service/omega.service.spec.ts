import {discardPeriodicTasks, fakeAsync, TestBed, tick} from '@angular/core/testing';

import {OmegaService} from './omega.service';
import {ImportService} from './import.service';
import {HeatEvent, TimingStateService} from './timing-state.service';
import {State} from '../model/state.model';
import {OmegaLivetimingSettingsImpl} from '../model/omega-livetiming-settings.model';

// Transmissions from docs/protocols/samples/osm6-example-heat.txt (event 1, heat 3, 4 lanes, 2 laps),
// heartbeats left out. Notation as in docs/protocols/omega-osm6.md.
const SAMPLE_HEAT = [
  '[SOH][DC2]9[DC4]TP[EOT]',
  '[SOH][STX][HOME]2S¬>¬¬200103¬¬¬¬[EOT]',
  '[SOH][STX][HOME]¬¬¬[STX]08.56:45.84¬[EOT]',
  '[SOH][STX][HOME]2I¬>¬¬200103¬¬¬1[EOT]',
  '[SOH][STX][HOME]1¬1[STX]¬¬¬¬¬¬43.27¬[EOT]',
  '[SOH][STX][HOME]2I¬>¬¬200103¬¬¬2[EOT]',
  '[SOH][STX][HOME]2¬1[STX]¬¬¬¬¬¬46.12¬[EOT]',
  '[SOH][STX][HOME]2I¬>¬¬200103¬¬¬3[EOT]',
  '[SOH][STX][HOME]3¬1[STX]¬¬¬¬¬¬46.42¬[EOT]',
  '[SOH][STX][HOME]2I¬>¬¬200103¬¬¬4[EOT]',
  '[SOH][STX][HOME]4¬1[STX]¬¬¬¬¬¬47.26¬[EOT]',
  '[SOH][STX][HOME]2A¬>¬¬200103¬¬¬1[EOT]',
  '[SOH][STX][HOME]1¬2[STX]¬¬¬¬1:36.44¬[EOT]',
  '[SOH][STX][HOME]2A¬>¬¬200103¬¬¬2[EOT]',
  '[SOH][STX][HOME]3¬2[STX]¬¬¬¬1:39.68¬[EOT]',
  '[SOH][STX][HOME]2AC>¬¬200103¬¬¬3[EOT]',
  '[SOH][STX][HOME]2¬2[STX]¬¬¬¬1:39.79¬[EOT]',
  '[SOH][STX][HOME]2A¬>¬¬200103¬¬¬4[EOT]',
  '[SOH][STX][HOME]4¬2[STX]¬¬¬¬1:43.06¬[EOT]',
];
const FINISH = [
  '[SOH][STX][HOME]1¬¬>¬¬200103¬¬¬¬[EOT]',
  '[SOH][STX][HOME]¬¬¬[STX]¬¬¬¬¬¬¬¬¬¬¬¬[EOT]',
];
const READY_NEXT_HEAT = [
  '[SOH][STX][HOME]0¬¬>¬¬200104¬¬¬¬[EOT]',
  '[SOH][STX][HOME]¬¬¬[STX]¬¬¬¬¬¬¬¬¬¬¬¬[EOT]',
];

const CONTROL: Record<string, number> = {SOH: 0x01, STX: 0x02, EOT: 0x04, HOME: 0x08, LF: 0x10, DC2: 0x12, DC4: 0x14};

function toBytes(notation: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < notation.length; i++) {
    if (notation[i] === '[') {
      const end = notation.indexOf(']', i);
      bytes.push(CONTROL[notation.slice(i + 1, end)]);
      i = end;
    } else {
      bytes.push(notation[i] === '¬' ? 0x20 : notation.charCodeAt(i));
    }
  }
  return bytes;
}

describe('OmegaService', () => {
  let service: OmegaService;
  let timingState: TimingStateService;
  let started: HeatEvent[];
  let finished: HeatEvent[];

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{
        provide: ImportService,
        useValue: jasmine.createSpyObj('ImportService', ['startHeat', 'laneTime', 'stopHeat'])
      }]
    });
    service = TestBed.inject(OmegaService);
    timingState = TestBed.inject(TimingStateService);
    started = [];
    finished = [];
    timingState.heatStarted.subscribe(e => started.push(e));
    timingState.heatFinished.subscribe(e => finished.push(e));
  });

  const feed = (lines: string[]) => lines.forEach(line => {
    const bytes = toBytes(line);
    (service as any).processSerialMessage({bytes, byteLength: bytes.length});
  });

  it('emits heatStarted on the start frame', () => {
    feed(SAMPLE_HEAT.slice(0, 3));

    expect(started.length).toBe(1);
    expect(started[0].source).toBe('omega');
    expect(started[0].heat.event).toBe(1);
    expect(started[0].heat.heat).toBe(3);
    expect(timingState.stateValue).toBe(State.RUNNING);
  });

  it('emits the finish snapshot with all splits before clearing them', () => {
    feed(SAMPLE_HEAT);
    expect(finished.length).toBe(0);

    feed(FINISH);

    expect(finished.length).toBe(1);
    const heat = finished[0].heat;
    expect(finished[0].source).toBe('omega');
    expect(heat.event).toBe(1);
    expect(heat.heat).toBe(3);
    expect(heat.competitors.size).toBe(4);
    // Splits keyed by metres (lap × lapIntervalMeters, default 100); times in 1/10000 s.
    expect(Array.from(heat.competitors.get(1)!.splits.entries())).toEqual([[100, 432700], [200, 964400]]);
    expect(heat.competitors.get(2)!.splits.get(200)).toBe(997900);
    expect(heat.competitors.get(4)!.lapM).toBe(200);

    expect(timingState.stateValue).toBe(State.READY);
    expect(timingState.currentHeatValue.competitors.get(1)!.splits.size).toBe(0);
  });

  it('does not emit a second finish on the following ready frame', () => {
    feed(SAMPLE_HEAT);
    feed(FINISH);
    feed(READY_NEXT_HEAT);

    expect(finished.length).toBe(1);
    expect(timingState.currentHeatValue.heat).toBe(4);
  });

  it('finishes on a ready frame when no finish frame was sent', () => {
    feed(SAMPLE_HEAT);
    feed(READY_NEXT_HEAT);

    expect(finished.length).toBe(1);
    expect(finished[0].heat.heat).toBe(3);
    expect(finished[0].heat.competitors.get(3)!.splits.size).toBe(2);
  });

  it('clears names left over from another source when a new heat comes in', () => {
    const competitor = timingState.getOrCreateCompetitor(1);
    competitor.first_name = 'Old';
    competitor.last_name = 'Name';
    competitor.team = 'SC Aue';
    feed(READY_NEXT_HEAT);

    expect(timingState.currentHeatValue.heat).toBe(4);
    expect(competitor.first_name).toBe('');
    expect(competitor.last_name).toBe('');
    expect(competitor.team).toBe('');
  });

  it('clears leftover names on the start frame of the same heat', () => {
    feed(SAMPLE_HEAT.slice(0, 1));
    timingState.mutateCurrentHeat(h => { h.event = 1; h.heat = 3; });
    timingState.getOrCreateCompetitor(2).first_name = 'Old';
    feed(SAMPLE_HEAT.slice(1, 3));

    expect(started[0].heat.competitors.get(2)!.first_name).toBe('');
  });

  describe('running time (OSM6 has none, so it is counted locally)', () => {
    let clock: number;
    beforeEach(() => {
      clock = 1000;
      service.now = () => clock;
    });

    it('counts from the start frame and freezes at the finish', fakeAsync(() => {
      feed(SAMPLE_HEAT.slice(0, 3));
      expect(timingState.currentHeatValue.runningTime).toBe(0);

      clock += 12_340;
      tick(200);
      expect(timingState.currentHeatValue.runningTime).toBe(123_400);

      clock += 84_100;
      feed(FINISH);
      expect(timingState.currentHeatValue.runningTime).toBe(964_400);
      expect(finished[0].heat.runningTime).toBe(964_400);

      clock += 5_000;
      tick(1000);
      expect(timingState.currentHeatValue.runningTime).toBe(964_400);
    }));

    it('clears the frozen time when the next heat is ready', fakeAsync(() => {
      feed(SAMPLE_HEAT.slice(0, 3));
      clock += 50_000;
      feed(FINISH);
      expect(timingState.currentHeatValue.runningTime).toBe(500_000);

      feed(READY_NEXT_HEAT);
      expect(timingState.currentHeatValue.runningTime).toBe(-1);
    }));

    it('stops the clock when a ready frame ends the heat', fakeAsync(() => {
      feed(SAMPLE_HEAT.slice(0, 3));
      clock += 30_000;
      feed(READY_NEXT_HEAT);
      clock += 30_000;
      tick(1000);
      expect(timingState.currentHeatValue.runningTime).toBe(-1);
      expect(finished[0].heat.runningTime).toBe(300_000);
    }));

    it('does not count in UNT4 mode', fakeAsync(() => {
      (service as any).settingsSubject.next(new OmegaLivetimingSettingsImpl({parserMode: 'UNT4'}));
      (service as any).beginHeat();
      clock += 10_000;
      tick(1000);
      expect((service as any).clockStartedAt).toBeNull();
      discardPeriodicTasks();
    }));
  });
});
