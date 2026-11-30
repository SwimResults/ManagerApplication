import {Meeting} from '@swimresults/angular';
import {linesToList, meetingsOfSeries, normalizeMeetId, shiftOneYear, suggestMeetId} from './meeting-form.functions';

describe('meeting form functions', () => {
    it('shifts by 52 weeks and keeps the weekday', () => {
        const shifted = shiftOneYear('2026-12-12T07:00:00Z');
        expect(shifted).toBe('2027-12-11T07:00:00Z');
        expect(new Date(shifted).getUTCDay()).toBe(new Date('2026-12-12T07:00:00Z').getUTCDay());
        expect(shiftOneYear('')).toBe('');
        expect(shiftOneYear('nonsense')).toBe('');
    });

    it('suggests the meet_id from the previous meeting', () => {
        expect(suggestMeetId('Pokale d. LH', 'PLHM25', '2026-12-11T07:00:00Z')).toBe('PLHM26');
        expect(suggestMeetId('IESC', 'IESC26', '2027-12-11T07:00:00Z')).toBe('IESC27');
    });

    it('suggests the meet_id from the series short name', () => {
        expect(suggestMeetId('IESC', undefined, '2026-12-12T07:00:00Z')).toBe('IESC26');
        expect(suggestMeetId('BMK SWS', 'BMKSWS', '2026-11-07T09:00:00Z')).toBe('BMKSWS26');
        expect(suggestMeetId('Größe-Pokal', undefined, '2026-01-01T09:00:00Z')).toBe('GROSSEPOKA26'); // ß → SS, cut to 10 + year
        expect(suggestMeetId('Ü', undefined, '2026-01-01T09:00:00Z')).toBe('U26');
        expect(suggestMeetId('', undefined, '2026-01-01T09:00:00Z')).toBe('');
        expect(suggestMeetId('IESC', undefined, '')).toBe('');
    });

    it('normalizes typed meet_ids', () => {
        expect(normalizeMeetId('bgf 26!')).toBe('BGF26');
        expect(normalizeMeetId('ABCDEFGHIJKLMNO')).toBe('ABCDEFGHIJKL');
    });

    it('lists the meetings of a series newest first, once each', () => {
        const m = (id: string, series: string, start: string) => ({_id: id, series: {_id: series}, date_start: start}) as unknown as Meeting;
        const list = [m('a', 's1', '2024-01-01T00:00:00Z'), m('b', 's2', '2025-01-01T00:00:00Z'), m('c', 's1', '2025-06-01T00:00:00Z'), m('a', 's1', '2024-01-01T00:00:00Z')];
        expect(meetingsOfSeries(list, 's1').map(x => x._id)).toEqual(['c', 'a']);
        expect(meetingsOfSeries(list, undefined)).toEqual([]);
    });

    it('splits subtitle lines', () => {
        expect(linesToList(' Kurzbahn \n\n Pokal ')).toEqual(['Kurzbahn', 'Pokal']);
    });
});
