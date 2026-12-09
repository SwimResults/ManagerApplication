import {TestBed} from '@angular/core/testing';
import {TranslateModule} from '@ngx-translate/core';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {LineupRuleEditorComponent} from './lineup-rule-editor.component';

describe('LineupRuleEditorComponent', () => {
  function create(rule: LineupRule) {
    TestBed.configureTestingModule({imports: [LineupRuleEditorComponent, TranslateModule.forRoot()]});
    const fixture = TestBed.createComponent(LineupRuleEditorComponent);
    fixture.componentRef.setInput('rule', rule);
    fixture.detectChanges();
    return fixture;
  }

  it('needs source events before it can be saved', () => {
    const fixture = create({id: 'r', name: 'Battle', ...exampleRule('M26', 40, [])});
    const editor = fixture.componentInstance;
    expect(editor.problems().map(p => p.code)).toEqual(['SOURCE_ONE']);
    expect(fixture.nativeElement.querySelector('button.primary').disabled).toBeTrue();

    editor.setEvents(0, '3, 7 12');
    fixture.detectChanges();
    expect(editor.problems()).toEqual([]);
    let saved: LineupRule | undefined;
    editor.saved.subscribe(r => saved = r);
    editor.save();
    expect(saved!.rounds[0].from.events).toEqual([3, 7, 12]);
    expect(saved!.rounds.length).toBe(3);
  });

  it('switches the source and the count mode with sensible defaults', () => {
    const editor = create({id: 'r', name: 'Battle', ...exampleRule('M26', 40, [3])}).componentInstance;
    editor.setSourceMode(0, 'heat');
    expect(editor.working()!.rounds[0]).toEqual(jasmine.objectContaining({from: {heat: 1}, score: 'points', lanes: 'keep', style: 'keep'}));
    editor.setSourceMode(0, 'events');
    expect(editor.working()!.rounds[0].score).toBe('bestPoints');

    editor.setCountMode(1, 'take'); // drop 2 → take 2
    expect(editor.working()!.rounds[1].take).toBe(2);
    expect('drop' in editor.working()!.rounds[1]).toBeFalse();
    editor.setCountMode(1, 'all');
    expect(editor.countMode(editor.working()!.rounds[1])).toBe('all');
  });

  it('sets the event of the source heat; empty or the target event means this event', () => {
    const editor = create({id: 'r', name: 'Battle', ...exampleRule('M26', 40, [3])}).componentInstance;
    editor.setSourceHeatEvent(1, '20');
    editor.setSourceHeat(1, '5');
    expect(editor.working()!.rounds[1].from).toEqual({event: 20, heat: 5});
    expect(editor.problems()).toEqual([]);
    editor.setSourceHeatEvent(1, '40');
    expect(editor.working()!.rounds[1].from).toEqual({heat: 5});
    expect(editor.problems().map(p => p.code)).toEqual(['SOURCE_HEAT_INVALID']);
    editor.setSourceHeatEvent(1, '20');
    editor.setSourceHeatEvent(1, ' ');
    expect(editor.working()!.rounds[1].from).toEqual({heat: 5});
  });

  it('adds and removes rounds; the new round eliminates from the last heat', () => {
    const editor = create({id: 'r', name: 'Battle', ...exampleRule('M26', 40, [3])}).componentInstance;
    editor.addRound();
    expect(editor.working()!.rounds[3]).toEqual(jasmine.objectContaining({heat: 4, from: {heat: 3}, drop: 2}));
    editor.removeRound(3);
    editor.patchRound(2, {lanes: 'fixed'});
    editor.setLaneOrder(2, '4, 5 3');
    expect(editor.working()!.rounds[2].laneOrder).toEqual([4, 5, 3]);
    editor.patchRound(2, {lanes: 'keep'});
    expect('laneOrder' in editor.working()!.rounds[2]).toBeFalse();
  });
});
