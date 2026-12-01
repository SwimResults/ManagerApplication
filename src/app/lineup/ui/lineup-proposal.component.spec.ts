import {TestBed} from '@angular/core/testing';
import {TranslateModule} from '@ngx-translate/core';
import {of, throwError} from 'rxjs';
import {MeetingImpl, Start, StartService} from '@swimresults/angular';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {RuleData} from '../functions/lineup-propose.functions';
import {LineupDataService} from '../service/lineup-data.service';
import {LineupProposalComponent} from './lineup-proposal.component';

const RULE: LineupRule = {id: 'r', name: 'Battle', ...exampleRule('M26', 40, [7])};
const athlete = (name: string) => [...name].map(c => c.charCodeAt(0).toString(16)).join('').padEnd(24, 'b').slice(0, 24);
const start = (event: number, name: string, extra: Partial<Start> = {}) => ({
  _id: `${event}${name}`, event, heat_number: 1, lane: 1, athlete: athlete(name), athlete_name: name, athlete_year: 2010,
  athlete_team: '0'.repeat(24), results: [], disqualification: {}, ...extra,
} as unknown as Start);

function data(starts: Start[]): RuleData {
  const byEvent: Record<number, Start[]> = {};
  starts.forEach(s => (byEvent[s.event!] ??= []).push(s));
  return {events: {7: {number: 7, distance: 100, styleKey: 'BACKSTROKE', genderKey: 'FEMALE'},
    40: {number: 40, distance: 100, genderKey: 'FEMALE'}}, starts: byEvent, course: 'LCM', firstLane: 1, laneCount: 8};
}

describe('LineupProposalComponent', () => {
  let startService: jasmine.SpyObj<StartService>;
  let loaded: RuleData;

  async function create(heat: number) {
    startService = jasmine.createSpyObj<StartService>('StartService', ['setHeatLineup']);
    TestBed.configureTestingModule({
      imports: [LineupProposalComponent, TranslateModule.forRoot()],
      providers: [
        {provide: StartService, useValue: startService},
        {provide: LineupDataService, useValue: {load: () => Promise.resolve(loaded)}},
      ],
    });
    const fixture = TestBed.createComponent(LineupProposalComponent);
    fixture.componentRef.setInput('rule', RULE);
    fixture.componentRef.setInput('heat', heat);
    fixture.componentRef.setInput('meeting', {meet_id: 'M26'} as MeetingImpl);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('blocks applying until a tie is resolved, then applies the line-up', async () => {
    // 9 qualify, 8th and 9th have equal points
    const points = [800, 700, 650, 600, 550, 500, 450, 400, 400];
    loaded = data(points.map((p, i) => start(7, `A${i}`, {points: p})));
    const fixture = await create(1);
    const c = fixture.componentInstance;
    expect(c.proposal()!.tie!.places).toBe(1);
    expect(c.canApply()).toBeFalse();
    expect(fixture.nativeElement.querySelectorAll('input[type=checkbox]').length).toBe(2);

    c.toggleChoice(c.proposal()!.tie!.candidates[1], true);
    fixture.detectChanges();
    expect(c.proposal()!.tie).toBeUndefined();
    expect(c.diff().filter(r => r.kind === 'new').length).toBe(8);
    expect(c.canApply()).toBeTrue();
    // the choice stays changeable
    expect(fixture.nativeElement.querySelectorAll('input[type=checkbox]').length).toBe(2);

    startService.setHeatLineup.and.returnValue(of([]));
    let applied = false;
    c.applied.subscribe(() => applied = true);
    c.apply();
    await fixture.whenStable();
    const [meeting, event, heat, entries] = startService.setHeatLineup.calls.mostRecent().args;
    expect([meeting, event, heat, entries.length]).toEqual(['M26', 40, 1, 8]);
    expect(entries.every(e => e.style === 'BACKSTROKE')).toBeTrue();
    expect(applied).toBeTrue();
  });

  it('refuses to remove starts that already have a result', async () => {
    const swum = {results: [{result_type: 'result_list', time: 70e9, added_at: '2026-06-01T10:00:00Z'}]};
    loaded = data([
      start(40, 'A', {heat_number: 1, lane: 4, points: 500}), start(40, 'B', {heat_number: 1, lane: 5, points: 400}),
      start(40, 'B', {heat_number: 2, lane: 5, ...swum}), start(40, 'A', {heat_number: 2, lane: 4}),
    ]);
    const rule = {...RULE, rounds: RULE.rounds.map(r => r.heat === 2 ? {...r, drop: 1} : r)};
    TestBed.resetTestingModule();
    const fixture = await create(2);
    fixture.componentRef.setInput('rule', rule);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const c = fixture.componentInstance;
    expect(c.blocked()).toBeTrue();
    expect(c.canApply()).toBeFalse();
    expect(fixture.nativeElement.querySelector('.notice.error')).toBeTruthy();
  });

  it('shows server errors', async () => {
    loaded = data([start(7, 'A', {points: 500})]);
    const fixture = await create(1);
    startService.setHeatLineup.and.returnValue(throwError(() => ({message: 'lineup conflict'})));
    fixture.componentInstance.apply();
    await fixture.whenStable();
    expect(fixture.componentInstance.error()).toBe('lineup conflict');
  });
});
