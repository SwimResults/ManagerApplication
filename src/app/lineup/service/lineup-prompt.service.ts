import {inject, Injectable, NgZone, OnDestroy} from '@angular/core';
import {Router} from '@angular/router';
import {MatSnackBar} from '@angular/material/snack-bar';
import {TranslateService} from '@ngx-translate/core';
import {Subscription} from 'rxjs';
import {TimingStateService} from '../../core/service/timing-state.service';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {ElectronService} from '../../core/service/electron.service';
import {isDisplayWindow} from '../../display/service/display-data.service';
import {LineupRule} from '../model/lineup-rule';
import {roundsAfterHeat} from '../functions/lineup-rule.functions';
import {LineupRulesService} from './lineup-rules.service';

export interface LineupPrompt {
  /** Event of the finished heat. */
  finishedEvent: number;
  finishedHeat: number;
  /** Target event and heat to prepare. */
  event: number;
  heat: number;
  rule: LineupRule;
}

/** Rounds of the meeting's rules that are built from the finished heat (of the target event or any other). */
export function promptsAfterFinish(rules: LineupRule[], meeting: string, event: number, heat: number): LineupPrompt[] {
  return rules
    .filter(r => r.meeting === meeting)
    .flatMap(rule => roundsAfterHeat(rule, event, heat).map(round => ({
      finishedEvent: event, finishedHeat: heat, event: rule.target.event, heat: round.heat, rule,
    })));
}

/**
 * After a heat that a rule's round is built from finished, offers to prepare that round's heat (snack bar → start lists
 * page of the target event with the proposal open). Nothing is applied without the operator. Main window only.
 */
@Injectable({
  providedIn: 'root'
})
export class LineupPromptService implements OnDestroy {
  private timing = inject(TimingStateService);
  private currentMeeting = inject(CurrentMeetingService);
  private rules = inject(LineupRulesService);
  private snackBar = inject(MatSnackBar);
  private translate = inject(TranslateService);
  private router = inject(Router);
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private subscription?: Subscription;

  start() {
    if (this.subscription || (this.electron.isElectron && isDisplayWindow())) return;
    this.subscription = this.timing.heatFinished.subscribe(e => {
      const meeting = this.currentMeeting.currentMeetingValue?.meet_id;
      if (!meeting) return;
      const [prompt] = promptsAfterFinish(this.rules.rulesValue, meeting, e.heat.event, e.heat.heat);
      if (prompt) this.ngZone.run(() => this.show(prompt));
    });
  }

  private show(prompt: LineupPrompt) {
    const text = this.translate.instant('LINEUP.PROMPT.TEXT', {
      finishedEvent: prompt.finishedEvent, finished: prompt.finishedHeat, event: prompt.event, heat: prompt.heat,
    });
    const ref = this.snackBar.open(text, this.translate.instant('LINEUP.PROMPT.ACTION'), {duration: 60_000});
    ref.onAction().subscribe(() => void this.router.navigate(['/lineup', prompt.event], {queryParams: {prepare: prompt.heat}}));
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }
}
