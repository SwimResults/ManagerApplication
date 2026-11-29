import {TestBed} from '@angular/core/testing';
import {DISPLAY_CONFIG_STORAGE_KEY, DisplayConfigService} from './display-config.service';
import {DEFAULT_PRESET_ID} from '../model/display-presets';
import {DISPLAY_CONFIG_FORMAT, DISPLAY_CONFIG_VERSION} from '../model/display-profile';

describe('DisplayConfigService (browser storage)', () => {
  let service: DisplayConfigService;

  beforeEach(async () => {
    window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY);
    service = TestBed.inject(DisplayConfigService);
    await service.whenLoaded();
  });

  afterEach(() => window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY));

  it('starts with the default config', () => {
    expect(service.configValue.profiles).toEqual([]);
    expect(service.configValue.defaultProfileId).toBe(DEFAULT_PRESET_ID);
    expect(service.resolve(undefined).id).toBe(DEFAULT_PRESET_ID);
    expect(service.profiles().length).toBe(7);
  });

  it('duplicates, renames, sets default and deletes, persisting each change', async () => {
    const copy = (await service.duplicate('preset-led-compact', 'Halle'))!;
    expect(copy.basedOn).toBe('preset-led-compact');
    expect(await service.rename(copy.id, 'Halle Nord')).toBeTrue();
    expect(await service.setDefault(copy.id)).toBeTrue();

    const stored = JSON.parse(window.localStorage.getItem(DISPLAY_CONFIG_STORAGE_KEY)!);
    expect(stored.defaultProfileId).toBe(copy.id);
    expect(stored.profiles[0].name).toBe('Halle Nord');
    expect(service.resolve(undefined).theme.background).toBe('#000000');

    expect(await service.deleteProfile(copy.id)).toBeTrue();
    expect(service.configValue.defaultProfileId).toBe(DEFAULT_PRESET_ID);
  });

  it('does not change presets', async () => {
    expect(await service.saveProfile({id: 'preset-final', name: 'x'})).toBeFalse();
    expect(await service.deleteProfile('preset-final')).toBeFalse();
    expect(await service.rename('preset-final', 'x')).toBeFalse();
  });

  it('loads, validates and reports a stored config', async () => {
    window.localStorage.setItem(DISPLAY_CONFIG_STORAGE_KEY, JSON.stringify({
      format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION,
      profiles: [{id: 'p1', name: 'A', unknown: true}], defaultProfileId: 'p1', nameSource: 'apiOnly'
    }));
    await service.load();
    expect(service.configValue.defaultProfileId).toBe('p1');
    expect(service.configValue.nameSource).toBe('apiOnly');
    expect(service.loadWarnings.join()).toContain('unknown');

    window.localStorage.setItem(DISPLAY_CONFIG_STORAGE_KEY, '{"format":"other"}');
    await service.load();
    expect(service.configValue.profiles).toEqual([]);
  });

  it('imports profiles from text', async () => {
    const result = await service.importText(JSON.stringify({
      format: DISPLAY_CONFIG_FORMAT, version: DISPLAY_CONFIG_VERSION, profiles: [{id: 'x', name: 'Importiert', theme: {accent: '#fff'}}]
    }));
    expect(result.error).toBeUndefined();
    expect(service.configValue.profiles.map(p => p.name)).toEqual(['Importiert']);
    expect((await service.importText('nope')).error).toBeDefined();
  });
});
