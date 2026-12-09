import {formatDisplayName, formatDisplayTime, nanosecondsToAlge, splitFullName, timeDiff} from './display-format.functions';

describe('display format functions', () => {
  it('converts API nanoseconds to ALGE units', () => {
    expect(nanosecondsToAlge(62_340_000_000)).toBe(623400);
    expect(nanosecondsToAlge(0)).toBeUndefined();
    expect(nanosecondsToAlge(undefined)).toBeUndefined();
  });

  it('splits full names at the last space', () => {
    expect(splitFullName('Anna Lena Müller')).toEqual({firstName: 'Anna Lena', lastName: 'Müller'});
    expect(splitFullName('  Ben   Schmidt ')).toEqual({firstName: 'Ben', lastName: 'Schmidt'});
    expect(splitFullName('Cher')).toEqual({lastName: 'Cher'});
    expect(splitFullName('')).toEqual({});
  });

  it('formats names', () => {
    const p = {name: 'Anna Müller', firstName: 'Anna', lastName: 'Müller'};
    expect(formatDisplayName(p, 'first last')).toBe('Anna Müller');
    expect(formatDisplayName(p, 'last, first')).toBe('Müller, Anna');
    expect(formatDisplayName(p, 'LAST first')).toBe('MÜLLER Anna');
    expect(formatDisplayName(p, 'f. last')).toBe('A. Müller');
    expect(formatDisplayName(p, 'last')).toBe('Müller');
    expect(formatDisplayName(p, 'first')).toBe('Anna');
    expect(formatDisplayName({name: 'SC Aue I'}, 'last')).toBe('SC Aue I');
    expect(formatDisplayName({name: 'Cher', lastName: 'Cher'}, 'last, first')).toBe('Cher');
  });

  it('formats times and differences', () => {
    expect(formatDisplayTime(623400)).toBe('1:02,34');
    expect(formatDisplayTime(283400)).toBe('28,34');
    expect(formatDisplayTime(283400, {decimal: '.'})).toBe('28.34');
    expect(formatDisplayTime(12300, {sign: true})).toBe('+1,23');
    expect(formatDisplayTime(-12300, {sign: true})).toBe('-1,23');
    expect(formatDisplayTime(undefined)).toBe('');
    expect(formatDisplayTime(283400, {mode: 'minutes'})).toBe('0:28,34');
    expect(formatDisplayTime(883400, {mode: 'seconds'})).toBe('88,34');
    expect(formatDisplayTime(623490, {precision: 'tenths'})).toBe('1:02,3');
  });

  it('computes differences only with both values', () => {
    expect(timeDiff(300000, 290000)).toBe(10000);
    expect(timeDiff(undefined, 290000)).toBeUndefined();
    expect(timeDiff(300000, undefined)).toBeUndefined();
    expect(timeDiff(300000, 0)).toBeUndefined();
  });
});
