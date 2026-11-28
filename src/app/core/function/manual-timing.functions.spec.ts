import {formatAlgeTime, millisecondsToAlgeTime, nextSplitMeters, parseTimeInput} from './manual-timing.functions';

describe('manual timing functions', () => {
    describe('parseTimeInput', () => {
        it('parses seconds with comma or dot', () => {
            expect(parseTimeInput('62,34')).toBe(623400);
            expect(parseTimeInput('62.34')).toBe(623400);
            expect(parseTimeInput(' 28 ')).toBe(280000);
        });

        it('parses minutes and hours', () => {
            expect(parseTimeInput('1:02,34')).toBe(623400);
            expect(parseTimeInput('1:02.345')).toBe(623450);
            expect(parseTimeInput('1:01:02,3')).toBe((3600 + 60 + 2) * 10000 + 3000);
        });

        it('rejects invalid input', () => {
            expect(parseTimeInput('')).toBeNull();
            expect(parseTimeInput(null)).toBeNull();
            expect(parseTimeInput('abc')).toBeNull();
            expect(parseTimeInput('1:75,00')).toBeNull();
            expect(parseTimeInput('1:60:00')).toBeNull();
            expect(parseTimeInput('1,23456')).toBeNull();
        });
    });

    describe('formatAlgeTime', () => {
        it('formats as m:ss,hh', () => {
            expect(formatAlgeTime(623400)).toBe('1:02,34');
            expect(formatAlgeTime(280000)).toBe('0:28,00');
            expect(formatAlgeTime(0)).toBe('0:00,00');
            expect(formatAlgeTime(36623400)).toBe('1:01:02,34');
        });

        it('formats missing values as placeholder', () => {
            expect(formatAlgeTime(-1)).toBe('--:--,--');
            expect(formatAlgeTime(undefined)).toBe('--:--,--');
        });

        it('round-trips with parseTimeInput', () => {
            expect(parseTimeInput(formatAlgeTime(1234500))).toBe(1234500);
        });
    });

    it('converts milliseconds to ALGE units', () => {
        expect(millisecondsToAlgeTime(62340)).toBe(623400);
        expect(millisecondsToAlgeTime(-5)).toBe(0);
    });

    it('computes the next split', () => {
        expect(nextSplitMeters(0, 50, 200)).toBe(50);
        expect(nextSplitMeters(50, 50, 200)).toBe(100);
        expect(nextSplitMeters(200, 50, 200)).toBe(200);
        expect(nextSplitMeters(30, 25, 0)).toBe(50);
    });
});
