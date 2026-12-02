import {TestBed} from '@angular/core/testing';
import {firstValueFrom} from 'rxjs';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {ElectronService} from '../../core/service/electron.service';
import {LINEUP_RULES_STORAGE_KEY, LineupRulesService} from './lineup-rules.service';

const rule = (id: string, meeting = 'M26', event = 40): LineupRule => ({id, name: id, ...exampleRule(meeting, event, [3])});

describe('LineupRulesService (browser storage)', () => {
  let service: LineupRulesService;

  beforeEach(async () => {
    window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY);
    service = TestBed.inject(LineupRulesService);
    await service.whenLoaded();
  });

  afterEach(() => window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY));

  it('saves, replaces, filters and deletes rules', async () => {
    expect(service.rulesValue).toEqual([]);
    expect(await service.saveRule(rule('a'))).toBeTrue();
    expect(await service.saveRule(rule('b', 'M26', 41))).toBeTrue();
    expect(await service.saveRule({...rule('a'), name: 'renamed'})).toBeTrue();
    expect(service.rulesValue.map(r => r.name)).toEqual(['renamed', 'b']);
    expect((await firstValueFrom(service.rulesFor('M26', 40))).map(r => r.id)).toEqual(['a']);
    expect((await firstValueFrom(service.rulesFor('OTHER'))).length).toBe(0);

    const stored = JSON.parse(window.localStorage.getItem(LINEUP_RULES_STORAGE_KEY)!);
    expect(stored.format).toBe('swimresults-lineup-rules');
    expect(stored.rules.length).toBe(2);

    expect(await service.deleteRule('a')).toBeTrue();
    await service.load();
    expect(service.rulesValue.map(r => r.id)).toEqual(['b']);
  });

  it('ignores files of another format', async () => {
    window.localStorage.setItem(LINEUP_RULES_STORAGE_KEY, '{"format":"swimresults-display","version":1,"profiles":[]}');
    await service.load();
    expect(service.rulesValue).toEqual([]);
  });
});

describe('LineupRulesService (Electron)', () => {
  it('reads and writes through main.js and reloads when another window saved', async () => {
    const listeners: Record<string, () => void> = {};
    let stored: unknown = null;
    const ipcRenderer = {
      on: (channel: string, fn: () => void) => listeners[channel] = fn,
      invoke: jasmine.createSpy('invoke').and.callFake(async (channel: string, file?: unknown) => {
        if (channel === 'lineup-rules:get') return stored;
        stored = file;
        return {success: true};
      }),
    };
    TestBed.configureTestingModule({providers: [{provide: ElectronService, useValue: {isElectron: true, ipcRenderer}}]});
    const service = TestBed.inject(LineupRulesService);
    await service.whenLoaded();

    expect(await service.saveRule(rule('a'))).toBeTrue();
    expect(ipcRenderer.invoke).toHaveBeenCalledWith('lineup-rules:set', jasmine.objectContaining({format: 'swimresults-lineup-rules'}));

    stored = {format: 'swimresults-lineup-rules', version: 1, rules: [rule('x')]};
    listeners['lineup-rules:changed']();
    await new Promise(resolve => setTimeout(resolve));
    expect(service.rulesValue.map(r => r.id)).toEqual(['x']);
  });
});

describe('LineupRulesService (sync kind)', () => {
  let service: LineupRulesService;

  beforeEach(async () => {
    window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY);
    service = TestBed.inject(LineupRulesService);
    await service.whenLoaded();
  });

  afterEach(() => window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY));

  it('marks the changed meeting dirty and keeps the state in the file', async () => {
    const changed: string[] = [];
    service.localChanges.subscribe(m => changed.push(m));
    await service.saveRule(rule('a', 'M26'));
    await service.saveRule(rule('b', 'OTHER'));
    expect(changed).toEqual(['M26', 'OTHER']);

    const local = service.getLocal('M26');
    expect(local.hasData).toBeTrue();
    expect(local.state).toEqual({serverVersion: 0, dirty: true});
    expect(local.data.rules.map(r => r.id)).toEqual(['a']);
    expect((local.data as unknown as Record<string, unknown>)['sync']).toBeUndefined();

    await service.markSynced('M26', 1, local.data);
    await service.load();
    expect(service.getLocal('M26').state).toEqual(jasmine.objectContaining({serverVersion: 1, dirty: false}));
    expect(service.getLocal('OTHER').state?.dirty).toBeTrue();
  });

  it('stays dirty if the rules changed after the upload started', async () => {
    await service.saveRule(rule('a', 'M26'));
    const uploaded = service.getLocal('M26').data;
    await service.saveRule({...rule('a', 'M26'), name: 'changed'});
    await service.markSynced('M26', 1, uploaded);
    expect(service.getLocal('M26').state).toEqual(jasmine.objectContaining({serverVersion: 1, dirty: true}));
  });

  it('replaces only the meeting\'s rules with the server\'s', async () => {
    await service.saveRule(rule('a', 'M26'));
    await service.saveRule(rule('b', 'OTHER'));
    const server = {format: 'swimresults-lineup-rules', version: 1, rules: [rule('x', 'ELSEWHERE')]};

    expect(service.sameAsLocal('M26', server)).toBeFalse();
    await service.applyServer('M26', server, 4);
    expect(service.rulesValue.map(r => `${r.id}@${r.meeting}`)).toEqual(['b@OTHER', 'x@M26']);
    expect(service.getLocal('M26').state).toEqual(jasmine.objectContaining({serverVersion: 4, dirty: false}));
    expect(service.sameAsLocal('M26', server)).toBeTrue();

    await expectAsync(service.applyServer('M26', {format: 'other'}, 5)).toBeRejected();
    expect(service.rulesValue.length).toBe(2);
  });
});
