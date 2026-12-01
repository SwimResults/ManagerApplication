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
  event: number;
  finishedHeat: number;
  heat: number;
  rule: LineupRule;
}

/** Rounds of the meeting's rules that are built from the finished heat. */
export function promptsAfterFinish(rules: LineupRule[], meeting: string, event: number, heat: number): LineupPrompt[] {
  return rules
    .filter(r => r.meeting === meeting && r.target.event === event)
    .flatMap(rule => roundsAfterHeat(rule, heat).map(round => ({event, finishedHeat: heat, heat: round.heat, rule})));
}

/**
 * After a heat of a rule's target event finished, offers to prepare the next heat (snack bar → start lists page with the
 * proposal open). Nothing is applied without the operator. Main window only.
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
    const text = this.translate.instant('LINEUP.PROMPT.TEXT', {event: prompt.event, finished: prompt.finishedHeat, heat: prompt.heat});
    const ref = this.snackBar.open(text, this.translate.instant('LINEUP.PROMPT.ACTION'), {duration: 60_000});
    ref.onAction().subscribe(() => void this.router.navigate(['/lineup', prompt.event], {queryParams: {prepare: prompt.heat}}));
  }

  ngOnDestroy() {
    this.subscription?.unsubscribe();
  }
}
