import {cleanSyncStates, decide, sameJson, syncedState} from './settings-sync.functions';

describe('settings sync functions', () => {
  const state = (serverVersion: number, dirty: boolean) => ({serverVersion, dirty});

  it('decides per case', () => {
    // nothing on the server
    expect(decide(undefined, false, undefined)).toBe('nothing');
    expect(decide(undefined, true, undefined)).toBe('upload');
    expect(decide(state(0, true), false, undefined)).toBe('upload'); // all rules deleted, still unsynced
    expect(decide(state(3, false), true, undefined)).toBe('upload'); // deleted on the server: upload again
    expect(decide(state(3, false), false, undefined)).toBe('nothing');
    // server has a document
    expect(decide(undefined, false, 2)).toBe('download');
    expect(decide(undefined, true, 2)).toBe('conflict'); // local data never synced, server has other data
    expect(decide(state(2, false), true, 2)).toBe('nothing');
    expect(decide(state(2, true), true, 2)).toBe('upload');
    expect(decide(state(2, false), true, 3)).toBe('download');
    expect(decide(state(2, true), true, 3)).toBe('conflict');
    expect(decide(state(5, false), true, 1)).toBe('download'); // deleted and created again on the server
    expect(decide(state(5, true), true, 1)).toBe('conflict');
  });

  it('builds the state after a sync', () => {
    expect(syncedState(4, false, new Date('2026-12-01T10:00:00Z')))
      .toEqual({serverVersion: 4, dirty: false, lastSyncedAt: '2026-12-01T10:00:00.000Z'});
  });

  it('cleans stored states', () => {
    expect(cleanSyncStates(null)).toEqual({});
    expect(cleanSyncStates([1])).toEqual({});
    expect(cleanSyncStates({
      A: {serverVersion: 2, dirty: false, lastSyncedAt: 'x', extra: 1},
      B: {serverVersion: -1, dirty: false},
      C: {serverVersion: 1.5, dirty: true},
      D: {serverVersion: 1},
      E: null,
    })).toEqual({A: {serverVersion: 2, dirty: false, lastSyncedAt: 'x'}});
  });

  it('compares JSON values ignoring key order', () => {
    expect(sameJson({a: 1, b: [1, {c: 2, d: 3}]}, {b: [1, {d: 3, c: 2}], a: 1})).toBeTrue();
    expect(sameJson({a: 1, x: undefined}, {a: 1})).toBeTrue();
    expect(sameJson([1, 2], [2, 1])).toBeFalse();
    expect(sameJson({a: 1}, {a: '1'})).toBeFalse();
  });
});
