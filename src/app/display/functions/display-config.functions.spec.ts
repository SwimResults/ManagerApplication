import {
  allProfiles, applyFinalOverrides, createDefaultDisplayConfig, diffProfile, setIn, createExportEnvelope, deepMerge, duplicateProfile, findProfile, importProfiles,
  migrateDisplayConfig, resolveProfile, sanitizeProfile, uniqueName, validateDisplayConfig
} from './display-config.functions';
import {DEFAULT_PRESET_ID, DEFAULT_PROFILE, PRESETS, STANDARD_SCENES} from '../model/display-presets';
import {DISPLAY_CONFIG_FORMAT, DISPLAY_CONFIG_VERSION, DisplayConfig, SCENE_TYPES, StoredProfile} from '../model/display-profile';

const envelope = (profiles: unknown[], extra: object = {}) =>
  ({format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, profiles, ...extra});

describe('display config functions', () => {
  describe('presets', () => {
    it('have unique ids and names and resolve to complete, valid profiles', () => {
      expect(new Set(PRESETS.map(p => p.id)).size).toBe(PRESETS.length);
      expect(new Set(PRESETS.map(p => p.name)).size).toBe(PRESETS.length);
      expect(PRESETS.length).toBe(8);
      for (const preset of PRESETS) {
        const warnings: string[] = [];
        const resolved = resolveProfile(preset);
        sanitizeProfile(resolved, preset.id, warnings);
        expect(warnings).withContext(preset.id).toEqual([]);
        expect(resolved.id).toBe(preset.id);
        expect(resolved.table.columns.length).toBeGreaterThan(0);
        // every preset has the standard scenes
        for (const scene of STANDARD_SCENES) {
          expect(resolved.scenes.some(s => s.id === scene.id)).withContext(`${preset.id} ${scene.id}`).toBeTrue();
        }
      }
    });

    it('the pixel preset uses pixel mode', () => {
      const pixel = resolveProfile(PRESETS.find(p => p.id === 'preset-led-pixel-384')!);
      expect(pixel.canvas.pixel).toEqual({enabled: true, width: 384, height: 192, x: 0, y: 0, integerScale: true});
      expect(pixel.theme.font.family).toBe('pixel');
    });
  });

  it('deepMerge merges objects, replaces arrays and keeps the base for undefined', () => {
    const base = {a: {b: 1, c: 2}, list: [1, 2], keep: 'x'};
    const merged = deepMerge(base, {a: {c: 3}, list: [9], keep: undefined});
    expect(merged).toEqual({a: {b: 1, c: 3}, list: [9], keep: 'x'});
    expect(base.a.c).toBe(2);
  });

  describe('resolveProfile', () => {
    it('fills a stored profile from its preset and the default', () => {
      const stored: StoredProfile = {id: 'p1', name: 'Mein LED', basedOn: 'preset-led-compact', theme: {accent: '#ff0000'}};
      const resolved = resolveProfile(stored);
      expect(resolved.name).toBe('Mein LED');
      expect(resolved.basedOn).toBe('preset-led-compact');
      expect(resolved.theme.accent).toBe('#ff0000');
      expect(resolved.theme.background).toBe('#000000');          // preset
      expect(resolved.time.decimal).toBe(',');                    // default
      expect(resolved.table.columns.map(c => c.id)).toEqual(['lane', 'name', 'time']);
    });

    it('merges scenes by id and keeps custom scenes', () => {
      const resolved = resolveProfile({
        id: 'p1', name: 'x',
        scenes: [{id: 'break', title: 'Mittagspause'}, {id: 'ceremony', type: 'message', title: 'Siegerehrung 12:00'}],
      });
      const breakScene = resolved.scenes.find(s => s.id === 'break')!;
      expect(breakScene.title).toBe('Mittagspause');
      expect(breakScene.showClock).toBeTrue();
      expect(resolved.scenes.find(s => s.id === 'ceremony')).toEqual(
        jasmine.objectContaining({type: 'message', enabled: true, title: 'Siegerehrung 12:00'}));
      expect(resolved.scenes.length).toBe(STANDARD_SCENES.length + 1);
    });

    it('applies final overrides only for finals and when enabled', () => {
      const stored: StoredProfile = {id: 'p1', name: 'x', finalOverrides: {theme: {accent: '#d4af37'}, header: {height: 20}, title: 'A-FINALE'}};
      expect(resolveProfile(stored).theme.accent).toBe(DEFAULT_PROFILE.theme.accent);
      const final = resolveProfile(stored, {final: true});
      expect(final.theme.accent).toBe('#d4af37');
      expect(final.header.height).toBe(20);
      expect(final.header.finalBadgeText).toBe('A-FINALE');
      const off = resolveProfile({...stored, automation: {finalOverrides: false}}, {final: true});
      expect(off.theme.accent).toBe(DEFAULT_PROFILE.theme.accent);
    });

    it('does not change the defaults', () => {
      const before = JSON.stringify(DEFAULT_PROFILE);
      resolveProfile({id: 'p1', name: 'x', theme: {highlight: {first: '#000'}}}, {final: true});
      expect(JSON.stringify(DEFAULT_PROFILE)).toBe(before);
    });
  });

  it('duplicates presets as based-on profiles and user profiles as copies', () => {
    const copy = duplicateProfile(PRESETS[2], 'Kopie');
    expect(copy).toEqual({id: copy.id, name: 'Kopie', basedOn: 'preset-led-compact'});
    expect(copy.id).toMatch(/^p-/);
    const user: StoredProfile = {id: 'p1', name: 'A', theme: {accent: '#123456'}};
    const userCopy = duplicateProfile(user, 'B');
    expect(userCopy.theme!.accent).toBe('#123456');
    expect(userCopy.id).not.toBe('p1');
    expect(uniqueName('A', ['A', 'A (2)'])).toBe('A (3)');
  });

  describe('migrateDisplayConfig', () => {
    it('rejects other files and newer versions', () => {
      expect(migrateDisplayConfig({format: 'other', version: 1}).error).toContain('not a SwimResults');
      expect(migrateDisplayConfig({format: DISPLAY_CONFIG_FORMAT}).error).toContain('version');
      expect(migrateDisplayConfig({format: DISPLAY_CONFIG_FORMAT, version: 99}).error).toContain('newer');
    });

    it('runs migrations step by step', () => {
      const result = migrateDisplayConfig({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [{id: 'a', name: 'A', colour: 'red'}]},
        {
          1: raw => ({...raw, profiles: (raw['profiles'] as any[]).map(p => ({...p, theme: {accent: p.colour}, colour: undefined}))}),
          2: raw => ({...raw, migratedTo3: true}),
        }, 3);
      expect(result.raw!['version']).toBe(3);
      expect(result.raw!['migratedTo3']).toBeTrue();
      expect((result.raw!['profiles'] as any[])[0].theme.accent).toBe('red');
      expect(migrateDisplayConfig({format: DISPLAY_CONFIG_FORMAT, version: 1}, {}, 2).error).toContain('no migration');
    });
  });

  describe('validateDisplayConfig', () => {
    it('accepts a valid config', () => {
      const raw = envelope([{id: 'p1', name: 'A', basedOn: 'preset-broadcast', automation: {nextHeatUntil: 30}}],
        {defaultProfileId: 'p1', nameSource: 'apiFirst', windows: [{profileId: 'p1', screenId: 2, fullscreen: true}]});
      const result = validateDisplayConfig(raw);
      expect(result.error).toBeUndefined();
      expect(result.warnings).toEqual([]);
      expect(result.config!.defaultProfileId).toBe('p1');
      expect(result.config!.nameSource).toBe('apiFirst');
      expect(result.config!.profiles[0].automation!.nextHeatUntil).toBe(30);
      expect(result.config!.windows.length).toBe(1);
    });

    it('reports unknown keys and invalid values instead of failing', () => {
      const result = validateDisplayConfig(envelope([
        {id: 'p1', name: 'A', foo: 1, theme: {accent: 5, font: {family: 'comic-sans'}},
          table: {columns: [{id: 'lane', width: 1, align: 'center', visible: true}, {id: 'nope', width: 1}]},
          scenes: [{title: 'no id'}, {id: 'custom-x', title: 'custom without type'}, {id: 'break', title: 'built-in diff'}]},
        {name: 'no id'},
        {id: 'p1', name: 'duplicate'},
        {id: 'preset-final', name: 'reserved'},
      ], {defaultProfileId: 'missing', extra: true}));
      expect(result.config!.profiles.length).toBe(1);
      const profile = result.config!.profiles[0];
      expect(profile.theme).toEqual({font: {}});
      expect(profile.table!.columns!.map(c => c.id)).toEqual(['lane']);
      expect(profile.scenes).toEqual([{id: 'break', title: 'built-in diff'}]);
      expect(result.config!.defaultProfileId).toBe(DEFAULT_PRESET_ID);
      const text = result.warnings.join('\n');
      for (const expected of ['profiles[0].foo: unknown key', 'profiles[0].theme.accent: invalid', 'theme.font.family: invalid',
        'columns[1].id: invalid', 'columns[1]', 'scenes[0]', 'profiles[1]: profile without id', 'used twice', 'reserved',
        'defaultProfileId', 'extra: unknown key']) {
        expect(text).withContext(expected).toContain(expected);
      }
    });

    it('fails on a wrong format', () => {
      expect(validateDisplayConfig({hello: 1}).error).toBeDefined();
      expect(validateDisplayConfig(null).error).toBeDefined();
    });

    it('round-trips the default config', () => {
      const config = createDefaultDisplayConfig();
      expect(validateDisplayConfig(JSON.parse(JSON.stringify(config))).config).toEqual(config);
    });
  });

  describe('export / import', () => {
    let config: DisplayConfig;
    beforeEach(() => {
      config = createDefaultDisplayConfig();
      config.profiles.push({id: 'p1', name: 'Halle A', basedOn: 'preset-projector-light', theme: {accent: '#123456'}});
    });

    it('exports user profiles and presets as based-on profiles', () => {
      const all = createExportEnvelope(config, undefined, new Date('2026-11-29T10:00:00Z'));
      expect(all).toEqual({format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, exportedAt: '2026-11-29T10:00:00.000Z',
        profiles: [config.profiles[0]]});
      const preset = createExportEnvelope(config, ['preset-final']);
      expect(preset.profiles[0]).toEqual(jasmine.objectContaining({name: 'Finale', basedOn: 'preset-final'}));
    });

    it('imports with new ids and names on conflict', () => {
      const exported = JSON.parse(JSON.stringify(createExportEnvelope(config)));
      const result = importProfiles(config, exported);
      expect(result.error).toBeUndefined();
      expect(result.added.length).toBe(1);
      expect(result.added[0].id).not.toBe('p1');
      expect(result.added[0].name).toBe('Halle A (2)');
      expect(result.added[0].theme!.accent).toBe('#123456');
      expect(result.config!.profiles.length).toBe(2);
      expect(config.profiles.length).toBe(1);
    });

    it('imports a preset copy and drops unknown presets', () => {
      const result = importProfiles(config, envelope([{id: 'x', name: 'Finale', basedOn: 'preset-final'},
        {id: 'y', name: 'Y', basedOn: 'preset-unknown'}]));
      expect(result.added.map(p => p.name)).toEqual(['Finale (2)', 'Y']);
      expect(result.added[1].basedOn).toBeUndefined();
      expect(result.warnings.join()).toContain('unknown preset');
    });

    it('reports files without profiles', () => {
      expect(importProfiles(config, envelope([])).error).toContain('no profiles');
      expect(importProfiles(config, envelope([{nope: 1}])).error).toContain('no valid profiles');
      expect(importProfiles(config, {format: 'x'}).error).toBeDefined();
    });
  });

  describe('diffProfile', () => {
    it('stores only id, name and basedOn for an unchanged copy', () => {
      const profile = resolveProfile({id: 'p1', name: 'A', basedOn: 'preset-broadcast'});
      expect(diffProfile(profile, 'preset-broadcast')).toEqual({id: 'p1', name: 'A', basedOn: 'preset-broadcast'});
    });

    it('round-trips edits for every preset', () => {
      for (const preset of PRESETS) {
        let edited = resolveProfile({id: 'p1', name: 'Edited', basedOn: preset.id});
        edited = setIn(edited, ['theme', 'accent'], '#123456');
        edited = setIn(edited, ['canvas', 'pixel'], {enabled: true, width: 512, height: 256, x: 10, y: 0, integerScale: false});
        edited = setIn(edited, ['table', 'columns'], edited.table.columns.slice(0, 2));
        edited = setIn(edited, ['scenes'], [
          ...edited.scenes.map(s => s.id === 'break' ? {...s, title: 'Mittag'} : s),
          {id: 'c1', type: 'message', enabled: true, title: 'Siegerehrung'},
        ]);
        const stored = diffProfile(edited, preset.id);
        expect(resolveProfile(stored)).withContext(preset.id).toEqual(edited);
        // what is saved goes through validation: it must keep everything
        const warnings: string[] = [];
        const validated = sanitizeProfile(JSON.parse(JSON.stringify(stored)), 'p', warnings)!;
        expect(warnings).withContext(preset.id).toEqual([]);
        expect(resolveProfile(validated)).withContext(preset.id).toEqual(edited);
        expect(stored.scenes).withContext(preset.id).toEqual([{id: 'break', title: 'Mittag'}, {id: 'c1', type: 'message', enabled: true, title: 'Siegerehrung'}]);
        expect(stored.theme).withContext(preset.id).toEqual({accent: '#123456'});
      }
    });
  });

  it('setIn copies along the path only', () => {
    const source = {a: {b: [1, 2], c: 1}, d: {e: 1}};
    const result = setIn(source, ['a', 'b', 1], 9);
    expect(result).toEqual({a: {b: [1, 9], c: 1}, d: {e: 1}});
    expect(source.a.b).toEqual([1, 2]);
    expect(result.d).toBe(source.d);
    expect(setIn({} as any, ['x', 'y'], 1)).toEqual({x: {y: 1}});
  });

  it('applyFinalOverrides applies theme, header and title', () => {
    const profile = resolveProfile({id: 'p', name: 'p', finalOverrides: {theme: {accent: '#d4af37'}, title: 'A-FINALE'}});
    const final = applyFinalOverrides(profile);
    expect(final.theme.accent).toBe('#d4af37');
    expect(final.header.finalBadgeText).toBe('A-FINALE');
    expect(profile.theme.accent).not.toBe('#d4af37');
    expect(applyFinalOverrides({...profile, automation: {...profile.automation, finalOverrides: false}})).toEqual(
      {...profile, automation: {...profile.automation, finalOverrides: false}});
  });

  it('finds presets and user profiles', () => {
    const config = createDefaultDisplayConfig();
    config.profiles.push({id: 'p1', name: 'A'});
    expect(allProfiles(config).length).toBe(PRESETS.length + 1);
    expect(findProfile(config, 'p1')!.name).toBe('A');
    expect(findProfile(config, DEFAULT_PRESET_ID)!.name).toBe('Klassisch dunkel');
    expect(findProfile(config, 'nope')).toBeUndefined();
    expect(SCENE_TYPES.length).toBe(8);
  });
});
