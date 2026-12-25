import {TestBed} from '@angular/core/testing';
import {
    formatOsm6Time,
    OSM6_EOT,
    osm6BlankPart2,
    osm6Heartbeat,
    osm6LaneMask,
    osm6LaneTime,
    osm6Notation,
    osm6Part1,
    osm6StartTimeOfDay
} from './osm6-encoder.functions';
import {OmegaService} from '../service/omega.service';
import {ImportService} from '../service/import.service';
import {TimingStateService} from '../service/timing-state.service';
import {OmegaLivetimingSettingsImpl} from '../model/omega-livetiming-settings.model';
import {State} from '../model/state.model';

// Event 1, heat 3, lanes 1–4, 2 laps, as in docs/protocols/samples/osm6-example-heat.txt
const HEAT = {lanes: [1, 2, 3, 4], laps: 2, event: 1, heat: 3};

/** Splits a byte stream into transmissions like main.js does (EOT-delimited, CR/LF dropped). */
function frames(stream: number[]): number[][] {
    const result: number[][] = [];
    let current: number[] = [];
    for (const byte of stream) {
        if (byte === 0x0a || byte === 0x0d) continue;
        current.push(byte);
        if (byte === OSM6_EOT) {
            result.push(current);
            current = [];
        }
    }
    return result;
}

describe('osm6-encoder', () => {
    it('reproduces the transmissions of the real capture', () => {
        expect(osm6Notation(osm6Heartbeat())).toBe('[SOH][DC2]9[DC4]TP[EOT]');
        expect(osm6Notation(osm6Part1({...HEAT, messageType: '2', timeKind: 'S', rank: 0})))
            .toBe('[SOH][STX][HOME]2S¬>¬¬200103¬¬¬¬[EOT]');
        expect(osm6Notation(osm6StartTimeOfDay(new Date(2026, 0, 1, 8, 56, 45, 840))))
            .toBe('[SOH][STX][HOME]¬¬¬[STX]08.56:45.84¬[EOT]');
        expect(osm6Notation(osm6Part1({...HEAT, messageType: '2', timeKind: 'I', rank: 1})))
            .toBe('[SOH][STX][HOME]2I¬>¬¬200103¬¬¬1[EOT]');
        expect(osm6Notation(osm6LaneTime(1, 1, 432700))).toBe('[SOH][STX][HOME]1¬1[STX]¬¬¬¬¬¬43.27¬[EOT]');
        expect(osm6Notation(osm6Part1({...HEAT, messageType: '2', timeKind: 'A', rank: 4})))
            .toBe('[SOH][STX][HOME]2A¬>¬¬200103¬¬¬4[EOT]');
        expect(osm6Notation(osm6LaneTime(4, 2, 1030600))).toBe('[SOH][STX][HOME]4¬2[STX]¬¬¬¬1:43.06¬[EOT]');
        expect(osm6Notation(osm6Part1({...HEAT, messageType: '1', timeKind: ' ', rank: 0})))
            .toBe('[SOH][STX][HOME]1¬¬>¬¬200103¬¬¬¬[EOT]');
        expect(osm6Notation(osm6BlankPart2())).toBe('[SOH][STX][HOME]¬¬¬[STX]¬¬¬¬¬¬¬¬¬¬¬¬[EOT]');
        expect(osm6Notation(osm6Part1({...HEAT, heat: 4, messageType: '0', timeKind: ' ', rank: 0})))
            .toBe('[SOH][STX][HOME]0¬¬>¬¬200104¬¬¬¬[EOT]');
    });

    it('formats times right-aligned and truncated to hundredths', () => {
        expect(formatOsm6Time(52345)).toBe('       5.23');
        expect(formatOsm6Time(623499)).toBe('    1:02.34');
        expect(formatOsm6Time(37234000)).toBe(' 1:02:03.40');
    });

    it('builds the lane mask with lane 1 in bit 4', () => {
        expect(osm6LaneMask([1, 2, 3, 4])).toBe('> ');
        expect(osm6LaneMask([1])).toBe('0 ');
        expect(osm6LaneMask([5, 6, 10])).toBe('!1');
        expect(osm6LaneMask([0, 11])).toBe('  ');
    });

    describe('round trip into OmegaService', () => {
        let importService: jasmine.SpyObj<ImportService>;
        let omega: OmegaService;
        let timingState: TimingStateService;

        beforeEach(() => {
            importService = jasmine.createSpyObj('ImportService', ['startHeat', 'laneTime', 'stopHeat']);
            TestBed.configureTestingModule({providers: [{provide: ImportService, useValue: importService}]});
            omega = TestBed.inject(OmegaService);
            timingState = TestBed.inject(TimingStateService);
            (omega as any).settingsSubject.next(new OmegaLivetimingSettingsImpl({lapIntervalMeters: 50}));
        });

        const receive = (...parts: number[][]) => frames(parts.flat()).forEach(bytes =>
            (omega as any).processSerialMessage({bytes, byteLength: bytes.length}));

        it('arrives as START, lane times with metres and STOP', () => {
            receive(osm6Part1({...HEAT, messageType: '0', timeKind: ' ', rank: 0}), osm6BlankPart2(), osm6Heartbeat());
            expect(timingState.currentHeatValue.event).toBe(1);
            expect(timingState.currentHeatValue.heat).toBe(3);
            // The receiver also sends STOP for the first Ready after startup (its state isn't READY yet).
            importService.stopHeat.calls.reset();

            receive(osm6Part1({...HEAT, messageType: '2', timeKind: 'S', rank: 0}), osm6StartTimeOfDay(new Date()));
            expect(importService.startHeat).toHaveBeenCalledOnceWith(1, 3);
            expect(timingState.stateValue).toBe(State.RUNNING);

            receive(osm6Part1({...HEAT, messageType: '2', timeKind: 'I', rank: 1}), osm6LaneTime(2, 1, 284500));
            receive(osm6Part1({...HEAT, messageType: '2', timeKind: 'A', rank: 1}), osm6LaneTime(2, 2, 623400));
            expect(importService.laneTime.calls.allArgs()).toEqual([
                [2, 284500, 50, false, {event: 1, heat: 3}],
                [2, 623400, 100, true, {event: 1, heat: 3}],
            ]);
            expect(importService.stopHeat).not.toHaveBeenCalled();

            receive(osm6Part1({...HEAT, messageType: '1', timeKind: ' ', rank: 0}), osm6BlankPart2());
            expect(importService.stopHeat).toHaveBeenCalledOnceWith(1, 3);
            expect(timingState.stateValue).toBe(State.READY);
        });
    });
});
