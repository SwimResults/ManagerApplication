import {DISPLAY_CONFIG_FORMAT} from '../model/display-profile';
import {DEFAULT_PRESET_ID} from '../model/display-presets';
import {
  applyEffectiveConfig, createDefaultStore, effectiveConfig, localSetFor, offerUnassignedExport, parseDisplayStore,
  parseProfileSet, syncDataOf
} from './display-store.functions';

const profile = (id: string) => ({id, name: id, basedOn: 'preset-led-compact'});
const v1 = (extra: object = {}) => ({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [profile('old')], defaultProfileId: 'old',
  nameSource: 'apiOnly', windows: [{screenId: 1, profileId: 'old'}], ...extra});

describe('display store functions', () => {
  it('migrates the old file: profiles become unassigned, windows stay', () => {
    const result = parseDisplayStore(v1());
    expect(result.migrated).toBeTrue();
    expect(result.store!.version).toBe(2);
    expect(result.store!.unassigned).toEqual({profiles: [profile('old')], defaultProfileId: 'old', nameSource: 'apiOnly'});
    expect(result.store!.windows).toEqual([{screenId: 1, profileId: 'old'}]);
    expect(result.store!.meetings).toEqual({});
  });

  it('migrates an old file without own settings to no unassigned set', () => {
    const result = parseDisplayStore({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [], defaultProfileId: DEFAULT_PRESET_ID,
      nameSource: 'timingFirst', windows: []});
    expect(result.store!.unassigned).toBeUndefined();
  });

  it('reads version 2 and drops invalid parts', () => {
    const result = parseDisplayStore({
      format: DISPLAY_CONFIG_FORMAT, version: 2, currentMeeting: 'A26',
      meetings: {A26: {profiles: [profile('pa')], defaultProfileId: 'pa', nameSource: 'apiFirst'}, BAD: 'x'},
      sync: {A26: {serverVersion: 2, dirty: false}, X: {}},
      unassigned: {profiles: [profile('old')], defaultProfileId: 'old', nameSource: 'apiOnly'},
      windows: [{profileId: 'pa'}, {screenId: 2}],
    });
    const store = result.store!;
    expect(Object.keys(store.meetings)).toEqual(['A26']);
    expect(store.meetings['A26'].nameSource).toBe('apiFirst');
    expect(store.sync).toEqual({A26: {serverVersion: 2, dirty: false}});
    expect(store.currentMeeting).toBe('A26');
    expect(store.unassigned?.profiles[0].id).toBe('old');
    expect(store.windows).toEqual([{profileId: 'pa'}]);
    expect(result.warnings.join()).toContain('meetings.BAD');
  });

  it('rejects other files and newer versions', () => {
    expect(parseDisplayStore({format: 'x'}).error).toBeDefined();
    expect(parseDisplayStore({format: DISPLAY_CONFIG_FORMAT, version: 3, meetings: {}}).error).toContain('newer');
  });

  it('resolves the effective config: own set, else old profiles, else presets only', () => {
    const store = parseDisplayStore(v1()).store!;
    expect(effectiveConfig(store).defaultProfileId).toBe('old');
    store.currentMeeting = 'A26';
    expect(localSetFor(store, 'A26')).toEqual(jasmine.objectContaining({adopted: true}));
    expect(effectiveConfig(store).profiles.map(p => p.id)).toEqual(['old']);
    store.meetings['A26'] = {profiles: [], defaultProfileId: 'preset-final', nameSource: 'timingFirst'};
    expect(effectiveConfig(store).defaultProfileId).toBe('preset-final');
    expect(effectiveConfig(store).windows).toEqual([{screenId: 1, profileId: 'old'}]);
    expect(offerUnassignedExport(store)).toBeTrue();

    const empty = createDefaultStore();
    empty.currentMeeting = 'B26';
    expect(effectiveConfig(empty).profiles).toEqual([]);
    expect(offerUnassignedExport(empty)).toBeFalse();
  });

  it('writes an effective config back', () => {
    const store = parseDisplayStore(v1()).store!;
    store.currentMeeting = 'A26';
    // only windows changed: the old profiles stay unassigned
    let result = applyEffectiveConfig(store, {...effectiveConfig(store), windows: []});
    expect(result.setChanged).toBeFalse();
    expect(result.store.unassigned).toBeDefined();
    expect(result.store.meetings['A26']).toBeUndefined();
    expect(result.store.windows).toEqual([]);
    // profiles changed: the meeting takes them over
    result = applyEffectiveConfig(store, {...effectiveConfig(store), nameSource: 'timingOnly'});
    expect(result.setChanged).toBeTrue();
    expect(result.store.unassigned).toBeUndefined();
    expect(result.store.meetings['A26'].nameSource).toBe('timingOnly');
    // no meeting ever selected: unassigned
    const none = createDefaultStore();
    result = applyEffectiveConfig(none, {...effectiveConfig(none), profiles: [profile('p')]});
    expect(result.setChanged).toBeFalse();
    expect(result.store.unassigned?.profiles[0].id).toBe('p');
  });

  it('builds and reads server data', () => {
    const data = syncDataOf({profiles: [profile('p')], defaultProfileId: 'p', nameSource: 'apiOnly'});
    expect(data.format).toBe(DISPLAY_CONFIG_FORMAT);
    expect(data.version).toBe(1);
    const warnings: string[] = [];
    expect(parseProfileSet({...data, windows: [{profileId: 'p'}]}, 'server', warnings)?.defaultProfileId).toBe('p');
    expect(warnings).toEqual([]);
    expect(parseProfileSet([1], 'server', warnings)).toBeNull();
  });
});
