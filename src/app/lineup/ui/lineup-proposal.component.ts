import {ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked} from '@angular/core';
import {TranslateModule} from '@ngx-translate/core';
import {MatIcon} from '@angular/material/icon';
import {firstValueFrom} from 'rxjs';
import {MeetingImpl, Start, StartService} from '@swimresults/angular';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {formatDisplayTime} from '../../display/functions/display-format.functions';
import {LineupRule} from '../model/lineup-rule';
import {
  Candidate, diffLineup, LineupDiffRow, proposeLineup, RuleData, toLineupEntries
} from '../functions/lineup-propose.functions';
import {LineupDataService} from '../service/lineup-data.service';

export type CandidateStatus = 'advances' | 'out' | 'tied';

/** Candidates shown below the cut before "show all". */
const BELOW_CUT = 3;

/**
 * Proposal for one heat of a rule: loads fresh data, shows the ranking (operator resolves ties at the cut) and the
 * changes to the heat, and applies the line-up through setHeatLineup.
 */
@Component({
  selector: 'sr-lineup-proposal',
  imports: [GroupBoxComponent, TranslateModule, MatIcon],
  templateUrl: './lineup-proposal.component.html',
  styles: `
    :host { display: block; }
    .notice { margin: var(--space-2); }
    td.num, th.num { font-variant-numeric: tabular-nums; text-align: right; }
    tr.out td { color: var(--text-muted); }
    h3 { margin: var(--space-3) var(--space-2) var(--space-1); }
    .button-row { padding: var(--space-2); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LineupProposalComponent {
  private dataService = inject(LineupDataService);
  private startService = inject(StartService);

  rule = input.required<LineupRule>();
  heat = input.required<number>();
  meeting = input.required<MeetingImpl>();
  /** The heat was changed on the server. */
  applied = output<Start[]>();
  closed = output<void>();

  loading = signal(false);
  applying = signal(false);
  error = signal('');
  success = signal(false);
  private data = signal<RuleData | null>(null);
  /** Keys of tied athletes the operator lets advance. */
  tieChoice = signal<string[]>([]);
  /** Show every candidate, not only those around the cut. */
  showAll = signal(false);

  proposal = computed(() => {
    const data = this.data();
    return data ? proposeLineup(this.rule(), this.heat(), data, this.tieChoice()) : null;
  });

  /** Candidates shown: those who advance, the tied ones and a few below the cut. */
  visibleRanked = computed<Candidate[]>(() => {
    const p = this.proposal();
    if (!p) return [];
    if (this.showAll()) return p.ranked;
    const lastTied = Math.max(-1, ...(p.tie?.candidates ?? []).map(c => p.ranked.indexOf(c)));
    return p.ranked.slice(0, Math.max(p.advance + BELOW_CUT, lastTied + 1));
  });

  /** Starts currently in the heat. */
  private current = computed<Start[]>(() =>
    (this.data()?.starts[this.rule().target.event] ?? []).filter(s => s.heat_number === this.heat()));

  diff = computed<LineupDiffRow[]>(() => {
    const p = this.proposal();
    return p && !p.tie ? diffLineup(this.current(), toLineupEntries(p)) : [];
  });

  /** Changes that would be refused (removing starts with results). */
  blocked = computed(() => this.diff().some(r => r.kind === 'removed' && r.hasResults));
  changes = computed(() => this.diff().filter(r => r.kind !== 'kept' || r.moved || r.restyled).length);
  canApply = computed(() => {
    const p = this.proposal();
    return !!p && !p.tie && p.entries.length > 0 && !this.blocked() && !this.applying() && this.changes() > 0;
  });

  constructor() {
    effect(() => {
      this.rule();
      this.heat();
      this.meeting();
      untracked(() => void this.load());
    });
  }

  async load() {
    this.loading.set(true);
    this.error.set('');
    this.success.set(false);
    this.tieChoice.set([]);
    try {
      this.data.set(await this.dataService.load(this.rule(), this.meeting()));
    } catch (error) {
      this.error.set(messageOf(error));
    } finally {
      this.loading.set(false);
    }
  }

  status(candidate: Candidate): CandidateStatus {
    const p = this.proposal()!;
    if (p.tie?.candidates.some(c => c.key === candidate.key)) return 'tied';
    return p.dropped.some(c => c.key === candidate.key) ? 'out' : 'advances';
  }

  isChosen(candidate: Candidate): boolean {
    return this.tieChoice().includes(candidate.key);
  }

  /** Tied athletes stay selectable after the tie is resolved, so the choice can be changed. */
  isTieCandidate(candidate: Candidate): boolean {
    const p = this.proposal()!;
    if (p.tie) return p.tie.candidates.some(c => c.key === candidate.key);
    return this.tieChoice().length > 0 && p.ranked.some(c => c.key === candidate.key && c.score === this.tiedScore());
  }

  private tiedScore(): number | undefined {
    const p = this.proposal()!;
    return p.ranked.find(c => this.tieChoice().includes(c.key))?.score;
  }

  toggleChoice(candidate: Candidate, on: boolean) {
    this.tieChoice.update(keys => on ? [...keys, candidate.key] : keys.filter(k => k !== candidate.key));
  }

  scoreText(candidate: Candidate): string {
    if (candidate.score === undefined) return '–';
    return this.proposal()!.round.score === 'time' ? formatDisplayTime(candidate.score) : `${candidate.score}`;
  }

  apply() {
    const p = this.proposal();
    if (!p || !this.canApply()) return;
    this.applying.set(true);
    this.error.set('');
    const meeting = this.rule().meeting;
    firstValueFrom(this.startService.setHeatLineup(meeting, this.rule().target.event, this.heat(), toLineupEntries(p)))
      .then(starts => {
        this.success.set(true);
        this.applied.emit(starts ?? []);
        return this.load().then(() => this.success.set(true));
      })
      .catch(error => this.error.set(messageOf(error)))
      .finally(() => this.applying.set(false));
  }
}

function messageOf(error: unknown): string {
  const e = error as {message?: string} | null;
  return e?.message ?? String(error ?? '');
}
