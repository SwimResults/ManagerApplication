import {ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {MatIcon} from '@angular/material/icon';
import {MeetingImpl, Start} from '@swimresults/angular';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {exampleRule, LineupRound, LineupRule} from '../model/lineup-rule';
import {createRulesFile, parseRulesFile, retargetRules, ruleProblems} from '../functions/lineup-rule.functions';
import {LineupRulesService} from '../service/lineup-rules.service';
import {LineupRuleEditorComponent} from './lineup-rule-editor.component';
import {LineupProposalComponent} from './lineup-proposal.component';

/**
 * "Startlisten-Regel" section of the event page: the rules whose target is this event, their rounds, and a proposal
 * per heat. `prepareHeat` (from the prompt after a finished heat) opens that heat's proposal.
 */
@Component({
  selector: 'sr-lineup-panel',
  imports: [GroupBoxComponent, TranslateModule, MatIcon, LineupRuleEditorComponent, LineupProposalComponent],
  templateUrl: './lineup-panel.component.html',
  styles: `
    :host { display: block; }
    .rounds { margin: 0; padding: 0; list-style: none; }
    .rounds li { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-2); border-top: 1px solid var(--border); }
    .rounds li:first-child { border-top: none; }
    .rounds .summary { flex: 1; }
    .rounds .heat { font-weight: 600; min-width: 4em; }
    sr-lineup-proposal { margin-top: var(--space-3); }
    .notice { margin: var(--space-2); }
    input[type=file] { display: none; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineupPanelComponent {
  private rulesService = inject(LineupRulesService);
  private translate = inject(TranslateService);

  meeting = input.required<MeetingImpl>();
  event = input.required<number>();
  /** Heat to open a proposal for (e.g. ?prepare=2). */
  prepareHeat = input<number | undefined>();
  applied = output<Start[]>();

  private allRules = toSignal(this.rulesService.rules, {initialValue: this.rulesService.rulesValue});
  rules = computed(() => this.allRules().filter(r => r.meeting === this.meeting().meet_id && r.target.event === this.event()));

  /** Rule being edited (a copy; new rules are not stored until saved). */
  editing = signal<LineupRule | null>(null);
  /** Open proposal. */
  active = signal<{ruleId: string; heat: number} | null>(null);
  activeRule = computed(() => this.rules().find(r => r.id === this.active()?.ruleId));
  message = signal<{kind: 'success' | 'error' | 'warning'; text: string} | null>(null);

  constructor() {
    effect(() => {
      const heat = this.prepareHeat();
      const rule = this.rules().find(r => r.rounds.some(round => round.heat === heat));
      if (heat && rule) untracked(() => this.active.set({ruleId: rule.id, heat}));
    });
  }

  create() {
    this.message.set(null);
    this.editing.set({
      id: this.rulesService.newRuleId(),
      name: this.translate.instant('LINEUP.DEFAULT_NAME'),
      ...exampleRule(this.meeting().meet_id, this.event(), []),
    });
  }

  edit(rule: LineupRule) {
    this.message.set(null);
    this.active.set(null);
    this.editing.set(rule);
  }

  async save(rule: LineupRule) {
    const ok = await this.rulesService.saveRule(rule);
    this.editing.set(null);
    this.message.set(ok ? null : {kind: 'error', text: this.translate.instant('LINEUP.SAVE_ERROR')});
  }

  async remove(rule: LineupRule) {
    if (!window.confirm(this.translate.instant('LINEUP.DELETE_CONFIRM', {name: rule.name}))) return;
    if (this.active()?.ruleId === rule.id) this.active.set(null);
    await this.rulesService.deleteRule(rule.id);
  }

  propose(rule: LineupRule, round: LineupRound) {
    this.active.set({ruleId: rule.id, heat: round.heat});
  }

  isValid(rule: LineupRule): boolean {
    return ruleProblems(rule).length === 0;
  }

  /** Summary of a round as translated parts ("aus WK 3, 7 · beste Punkte · die besten 8 · …"). */
  summary(round: LineupRound): string {
    const t = (key: string, params?: object) => this.translate.instant(key, params);
    const from = round.from.events?.length
      ? t('LINEUP.ROUND.FROM_EVENTS', {events: round.from.events.join(', ')})
      : round.from.event !== undefined ? t('LINEUP.ROUND.FROM_EVENT_HEAT', {event: round.from.event, heat: round.from.heat})
        : t('LINEUP.ROUND.FROM_HEAT', {heat: round.from.heat});
    const count = round.take !== undefined ? t('LINEUP.ROUND.TAKE', {n: round.take})
      : round.drop !== undefined ? t('LINEUP.ROUND.DROP', {n: round.drop}) : t('LINEUP.COUNT.all');
    const lanes = round.lanes === 'fixed' ? `${t('LINEUP.LANES.fixed')} (${(round.laneOrder ?? []).join(', ')})` : t(`LINEUP.LANES.${round.lanes}`);
    return [from, t(`LINEUP.SCORE.${round.score}`), count, lanes, t(`LINEUP.STYLE.${round.style}`)].join(' · ');
  }

  export(rule: LineupRule) {
    const blob = new Blob([JSON.stringify(createRulesFile([rule]), null, 2)], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${rule.name.replace(/[\\/:*?"<>|]/g, '_') || 'regel'}.srrules`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async import(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    let parsed;
    try {
      parsed = parseRulesFile(JSON.parse(await file.text()));
    } catch (error) {
      parsed = {error: (error as Error).message, warnings: []};
    }
    if (!parsed.file) {
      this.message.set({kind: 'error', text: this.translate.instant('LINEUP.IMPORT_ERROR', {error: parsed.error})});
      return;
    }
    const rules = retargetRules(parsed.file.rules, this.meeting().meet_id, this.event(), () => this.rulesService.newRuleId());
    for (const rule of rules) await this.rulesService.saveRule(rule);
    this.message.set({
      kind: parsed.warnings.length ? 'warning' : 'success',
      text: [this.translate.instant('LINEUP.IMPORTED', {count: rules.length}), ...parsed.warnings].join(' '),
    });
  }
}
