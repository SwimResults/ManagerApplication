import {TestBed} from '@angular/core/testing';
import {BehaviorSubject} from 'rxjs';
import {MeetingImpl} from '@swimresults/angular';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {decide} from '../../core/settings-sync/settings-sync.functions';
import {DISPLAY_CONFIG_STORAGE_KEY, DISPLAY_LAST_PROFILE_KEY, DisplayConfigService} from './display-config.service';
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
    expect(service.profiles().length).toBe(8);
  });

  it('duplicates, renames, sets default and deletes, persisting each change', async () => {
    const copy = (await service.duplicate('preset-led-compact', 'Halle'))!;
    expect(copy.basedOn).toBe('preset-led-compact');
    expect(await service.rename(copy.id, 'Halle Nord')).toBeTrue();
    expect(await service.setDefault(copy.id)).toBeTrue();

    // no meeting selected yet: the profile set is kept as `unassigned`
    const stored = JSON.parse(window.localStorage.getItem(DISPLAY_CONFIG_STORAGE_KEY)!);
    expect(stored.version).toBe(2);
    expect(stored.unassigned.defaultProfileId).toBe(copy.id);
    expect(stored.unassigned.profiles[0].name).toBe('Halle Nord');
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

describe('DisplayConfigService (profiles per meeting)', () => {
  let service: DisplayConfigService;
  let meeting: BehaviorSubject<MeetingImpl>;
  const stored = () => JSON.parse(window.localStorage.getItem(DISPLAY_CONFIG_STORAGE_KEY)!);
  const select = async (meetId: string) => {
    meeting.next({meet_id: meetId} as MeetingImpl);
    await new Promise(resolve => setTimeout(resolve));
  };
  const profile = (id: string, name = id) => ({id, name, basedOn: 'preset-led-compact'});

  beforeEach(async () => {
    window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY);
    meeting = new BehaviorSubject({} as MeetingImpl);
    TestBed.configureTestingModule({
      providers: [{provide: CurrentMeetingService, useValue: {currentMeeting: meeting.asObservable()}}],
    });
  });

  afterEach(() => window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY));

  async function start(file?: object) {
    if (file) window.localStorage.setItem(DISPLAY_CONFIG_STORAGE_KEY, JSON.stringify(file));
    service = TestBed.inject(DisplayConfigService);
    await service.whenLoaded();
    service.followCurrentMeeting();
  }

  it('keeps a profile set per meeting and the windows per PC', async () => {
    await start();
    await select('A26');
    await service.saveProfile(profile('pa'));
    await service.save({...service.configValue, windows: [{screenId: 1, profileId: 'pa'}]});
    await select('B26');
    expect(service.configValue.profiles).toEqual([]);
    expect(service.configValue.windows).toEqual([{screenId: 1, profileId: 'pa'}]);
    await service.saveProfile(profile('pb'));
    await select('A26');
    expect(service.configValue.profiles.map(p => p.id)).toEqual(['pa']);

    const file = stored();
    expect(file.currentMeeting).toBe('A26');
    expect(Object.keys(file.meetings)).toEqual(['A26', 'B26']);
    expect(file.meetings.A26.windows).toBeUndefined();
    expect(file.sync.A26.dirty).toBeTrue();
  });

  it('marks a meeting dirty only when its profile set changes', async () => {
    await start();
    await select('A26');
    const changes: string[] = [];
    service.localChanges.subscribe(m => changes.push(m));
    await service.save({...service.configValue, windows: [{screenId: 2, profileId: 'x'}]});
    expect(changes).toEqual([]);
    await service.saveProfile(profile('pa'));
    expect(changes).toEqual(['A26']);
    expect(service.getLocal('A26').state).toEqual({serverVersion: 0, dirty: true});
  });

  it('migrates old profiles: shown for a meeting without profiles, its own after an upload', async () => {
    await start({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [profile('old')], defaultProfileId: 'old',
      nameSource: 'apiOnly', windows: [{screenId: 1, profileId: 'old'}]});
    expect(service.configValue.defaultProfileId).toBe('old'); // no meeting yet
    await select('A26');
    expect(service.configValue.profiles.map(p => p.id)).toEqual(['old']);
    expect(service.configValue.windows.length).toBe(1);

    const local = service.getLocal('A26');
    expect(local.hasData).toBeTrue();
    expect(local.state).toEqual({serverVersion: 0, dirty: false}); // server wins if it has profiles
    expect(decide(local.state, local.hasData, undefined)).toBe('upload');
    expect(decide(local.state, local.hasData, 3)).toBe('download');

    await service.markSynced('A26', 1, local.data);
    expect(stored().unassigned).toBeUndefined();
    expect(stored().meetings.A26.defaultProfileId).toBe('old');
    await select('B26');
    expect(service.configValue.profiles).toEqual([]);
  });

  it('migrates old profiles: the server wins and the old ones are offered for export', async () => {
    await start({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [profile('old')], defaultProfileId: 'old', nameSource: 'apiOnly'});
    await select('A26');
    const offered: boolean[] = [];
    service.oldProfilesOffered.subscribe(o => offered.push(o));
    await service.applyServer('A26', {format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [profile('srv')],
      defaultProfileId: 'srv', nameSource: 'timingFirst'}, 4);
    expect(service.configValue.profiles.map(p => p.id)).toEqual(['srv']);
    expect(service.getLocal('A26').state).toEqual(jasmine.objectContaining({serverVersion: 4, dirty: false}));
    expect(stored().unassigned.profiles[0].id).toBe('old');
    expect(offered[offered.length - 1]).toBeTrue();

    await select('B26'); // another meeting without profiles still gets the old ones
    expect(service.configValue.profiles.map(p => p.id)).toEqual(['old']);
  });

  it('takes the old profiles over when a meeting changes them', async () => {
    await start({format: DISPLAY_CONFIG_FORMAT, version: 1, profiles: [profile('old')], defaultProfileId: 'old', nameSource: 'apiOnly'});
    await select('A26');
    await service.rename('old', 'Renamed');
    expect(stored().unassigned).toBeUndefined();
    expect(stored().meetings.A26.profiles[0].name).toBe('Renamed');
    expect(service.getLocal('A26').state?.dirty).toBeTrue();
  });

  it('remembers the last used profile per meeting', async () => {
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
    await start();
    await select('A26');
    await service.saveProfile(profile('pa'));
    expect(service.lastProfileId()).toBeUndefined();
    service.rememberProfile('pa');
    expect(service.lastProfileId()).toBe('pa');
    await select('B26');
    expect(service.lastProfileId()).toBeUndefined(); // B26 has no profile "pa" and nothing remembered
    service.rememberProfile('preset-final');
    await select('A26');
    expect(service.lastProfileId()).toBe('pa');
    await service.deleteProfile('pa');
    expect(service.lastProfileId()).toBeUndefined(); // deleted profiles are not offered
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
  });

  it('compares and rejects server data', async () => {
    await start();
    await select('A26');
    await service.saveProfile(profile('pa'));
    const data = service.getLocal('A26').data;
    expect(service.sameAsLocal('A26', structuredClone(data))).toBeTrue();
    expect(service.sameAsLocal('A26', {...data, nameSource: 'apiOnly'})).toBeFalse();
    await expectAsync(service.applyServer('A26', {format: 'other'}, 2)).toBeRejected();
    expect(service.configValue.profiles.map(p => p.id)).toEqual(['pa']);
  });

  it('stays dirty if the profiles changed after the upload started', async () => {
    await start();
    await select('A26');
    await service.saveProfile(profile('pa'));
    const uploaded = service.getLocal('A26').data;
    await service.saveProfile(profile('pb'));
    await service.markSynced('A26', 1, uploaded);
    expect(service.getLocal('A26').state).toEqual(jasmine.objectContaining({serverVersion: 1, dirty: true}));
  });
});
