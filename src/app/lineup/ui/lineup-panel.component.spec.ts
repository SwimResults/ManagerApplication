import {TestBed} from '@angular/core/testing';
import {TranslateModule} from '@ngx-translate/core';
import {MeetingImpl} from '@swimresults/angular';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {LINEUP_RULES_STORAGE_KEY, LineupRulesService} from '../service/lineup-rules.service';
import {LineupDataService} from '../service/lineup-data.service';
import {LineupPanelComponent} from './lineup-panel.component';

describe('LineupPanelComponent', () => {
  beforeEach(() => window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY));
  afterEach(() => window.localStorage.removeItem(LINEUP_RULES_STORAGE_KEY));

  async function create(prepareHeat?: number) {
    TestBed.configureTestingModule({
      imports: [LineupPanelComponent, TranslateModule.forRoot()],
      providers: [{provide: LineupDataService, useValue: {load: () => new Promise(() => {})}}],
    });
    await TestBed.inject(LineupRulesService).whenLoaded();
    const fixture = TestBed.createComponent(LineupPanelComponent);
    fixture.componentRef.setInput('meeting', {meet_id: 'M26'} as MeetingImpl);
    fixture.componentRef.setInput('event', 40);
    fixture.componentRef.setInput('prepareHeat', prepareHeat);
    fixture.detectChanges();
    return fixture;
  }

  it('creates a rule for this event from the template and saves it', async () => {
    const fixture = await create();
    const panel = fixture.componentInstance;
    expect(panel.rules()).toEqual([]);
    panel.create();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('sr-lineup-rule-editor')).toBeTruthy();
    const rule = {...panel.editing()!, rounds: exampleRule('M26', 40, [3]).rounds};
    await panel.save(rule);
    fixture.detectChanges();
    expect(panel.rules().map(r => [r.meeting, r.target.event, r.rounds.length])).toEqual([['M26', 40, 3]]);
    expect(fixture.nativeElement.querySelectorAll('.rounds li').length).toBe(3);
  });

  it('opens the proposal of the prepared heat', async () => {
    const rule: LineupRule = {id: 'r1', name: 'Battle', ...exampleRule('M26', 40, [3])};
    window.localStorage.setItem(LINEUP_RULES_STORAGE_KEY, JSON.stringify({format: 'swimresults-lineup-rules', version: 1, rules: [rule]}));
    const fixture = await create(2);
    fixture.detectChanges();
    expect(fixture.componentInstance.active()).toEqual({ruleId: 'r1', heat: 2});
    expect(fixture.nativeElement.querySelector('sr-lineup-proposal')).toBeTruthy();
    expect(fixture.componentInstance.summary(rule.rounds[1])).toContain('LINEUP.ROUND.FROM_HEAT');
    expect(fixture.componentInstance.summary({...rule.rounds[1], from: {event: 20, heat: 2}})).toContain('LINEUP.ROUND.FROM_EVENT_HEAT');
  });
});
