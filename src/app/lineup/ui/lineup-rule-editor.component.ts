import {ChangeDetectionStrategy, Component, computed, effect, input, output, signal} from '@angular/core';
import {TranslateModule} from '@ngx-translate/core';
import {MatIcon} from '@angular/material/icon';
import {LANE_MODES, LineupRound, LineupRule, SCORE_KEYS, STYLE_MODES} from '../model/lineup-rule';
import {parseNumberList, RuleProblem, ruleProblems} from '../functions/lineup-rule.functions';

type CountMode = 'all' | 'take' | 'drop';

/** Form for one start list rule: name and rounds (one row per heat). Emits the edited rule on save. */
@Component({
  selector: 'sr-lineup-rule-editor',
  imports: [TranslateModule, MatIcon],
  templateUrl: './lineup-rule-editor.component.html',
  styles: `
    .form-grid { margin-bottom: var(--space-3); }
    table.data td { vertical-align: top; }
    td.heat input { width: 4em; }
    td input.events { width: 9em; }
    .heat-source { display: flex; gap: var(--space-2); margin-top: var(--space-1); white-space: nowrap; }
    .heat-source input { width: 4.5em; margin-left: var(--space-1); }
    td.count { white-space: nowrap; }
    td.count input { width: 4em; margin-left: var(--space-1); }
    td input.lane-order { width: 9em; margin-top: var(--space-1); display: block; }
    .problems { margin: var(--space-3) 0; }
    .problems ul { margin: 0; padding-left: var(--space-4); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineupRuleEditorComponent {
  rule = input.required<LineupRule>();
  saved = output<LineupRule>();
  cancelled = output<void>();

  readonly scoreKeys = SCORE_KEYS;
  readonly laneModes = LANE_MODES;
  readonly styleModes = STYLE_MODES;
  readonly countModes: CountMode[] = ['all', 'take', 'drop'];

  working = signal<LineupRule | null>(null);
  problems = computed<RuleProblem[]>(() => this.working() ? ruleProblems(this.working()!) : []);

  constructor() {
    effect(() => this.working.set(structuredClone(this.rule())));
  }

  setName(name: string) {
    this.working.update(r => r && {...r, name});
  }

  patchRound(index: number, change: Partial<LineupRound>) {
    this.working.update(r => r && {...r, rounds: r.rounds.map((round, i) => i === index ? clean({...round, ...change}) : round)});
  }

  sourceMode(round: LineupRound): 'events' | 'heat' {
    return round.from.heat !== undefined ? 'heat' : 'events';
  }

  setSourceMode(index: number, mode: 'events' | 'heat') {
    const round = this.working()!.rounds[index];
    if (mode === 'heat') {
      this.patchRound(index, {from: {heat: Math.max(1, round.heat - 1)}, score: 'points', lanes: 'keep', style: 'keep'});
    } else {
      this.patchRound(index, {from: {events: []}, score: 'bestPoints', lanes: 'seeded', style: 'fromBestEvent'});
    }
  }

  setEvents(index: number, text: string) {
    this.patchRound(index, {from: {events: parseNumberList(text)}});
  }

  setSourceHeat(index: number, value: string) {
    const from = this.working()!.rounds[index].from;
    this.patchRound(index, {from: {...from, heat: Number(value) || 0}});
  }

  /** Event of the source heat; empty or the target event = this event (stored without `event`). */
  setSourceHeatEvent(index: number, value: string) {
    const {event: _event, ...from} = this.working()!.rounds[index].from;
    const event = value.trim() === '' ? undefined : Number(value);
    this.patchRound(index, {from: event === undefined || event === this.working()!.target.event ? from : {...from, event}});
  }

  countMode(round: LineupRound): CountMode {
    return round.take !== undefined ? 'take' : round.drop !== undefined ? 'drop' : 'all';
  }

  countValue(round: LineupRound): number {
    return round.take ?? round.drop ?? 0;
  }

  setCount(index: number, mode: CountMode, value: number) {
    const n = Math.max(0, Math.floor(value || 0));
    this.patchRound(index, {take: mode === 'take' ? n : undefined, drop: mode === 'drop' ? n : undefined});
  }

  /** Switching keeps the number if there was one, else 8 for take and 2 for drop. */
  setCountMode(index: number, mode: CountMode) {
    const current = this.countValue(this.working()!.rounds[index]);
    this.setCount(index, mode, current || (mode === 'take' ? 8 : 2));
  }

  setLaneOrder(index: number, text: string) {
    this.patchRound(index, {laneOrder: text.split(/[\s,;]+/).filter(Boolean).map(Number).filter(n => Number.isInteger(n) && n >= 0)});
  }

  addRound() {
    this.working.update(r => {
      if (!r) return r;
      const last = r.rounds[r.rounds.length - 1];
      const heat = (last?.heat ?? 0) + 1;
      const round: LineupRound = last
        ? {heat, from: {heat: last.heat}, score: 'points', drop: last.drop ?? 2, lanes: 'keep', style: 'keep'}
        : {heat: 1, from: {events: []}, score: 'bestPoints', take: 8, lanes: 'seeded', style: 'fromBestEvent'};
      return {...r, rounds: [...r.rounds, round]};
    });
  }

  removeRound(index: number) {
    this.working.update(r => r && {...r, rounds: r.rounds.filter((_round, i) => i !== index)});
  }

  save() {
    const rule = this.working();
    if (rule && !this.problems().length) this.saved.emit({...rule, name: rule.name.trim()});
  }

  eventsText(round: LineupRound): string {
    return (round.from.events ?? []).join(', ');
  }
}

/** Drops keys that are undefined (so the stored rule has no `"take": undefined`) and laneOrder unless fixed. */
function clean(round: LineupRound): LineupRound {
  const result = {...round};
  if (result.lanes !== 'fixed') delete result.laneOrder;
  (Object.keys(result) as (keyof LineupRound)[]).forEach(key => result[key] === undefined && delete result[key]);
  return result;
}
