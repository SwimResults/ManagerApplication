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
