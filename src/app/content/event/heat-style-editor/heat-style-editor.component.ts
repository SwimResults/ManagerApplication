import {ChangeDetectionStrategy, Component, inject, input, output, signal} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {TranslateModule} from '@ngx-translate/core';
import {switchMap} from 'rxjs';
import {HeatLineupEntry, lineupEntryOf, Start, StartImpl, StartService} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';

/** Styles a start can swim instead of the event's style. */
export const STYLE_KEYS = ['FREESTYLE', 'BACKSTROKE', 'BREASTSTROKE', 'BUTTERFLY', 'MEDLEY'] as const;

/** The heat's line-up unchanged, except the given start's style ('' = the event's style). */
export function lineupWithStyle(starts: Start[], startId: string, style: string): HeatLineupEntry[] {
  return starts.filter(s => !s.emptyLane).map(s => lineupEntryOf(s, s._id === startId ? {style} : {}));
}

/**
 * Own style per start of one heat. A change re-reads the heat's starts and sends the complete line-up
 * (`setHeatLineup`), so starts added meanwhile by someone else are kept.
 */
@Component({
  selector: 'sr-heat-style-editor',
  imports: [GroupBoxComponent, TranslateModule, MatIcon],
  templateUrl: './heat-style-editor.component.html',
  styles: `
    td.lane, td.year { font-variant-numeric: tabular-nums; }
    td.style select { width: 100%; }
    .notice { margin: var(--space-2); }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeatStyleEditorComponent {
  private startService = inject(StartService);

  meeting = input.required<string>();
  event = input.required<number>();
  heat = input.required<number>();
  /** API style key of the event, for the "as event" option. */
  eventStyle = input('');
  boxTitle = input('');
  starts = input.required<StartImpl[]>();
  /** The heat's starts after a successful change. */
  changed = output<Start[]>();

  readonly styleKeys = STYLE_KEYS;
  /** Id of the start being saved. */
  saving = signal<string | null>(null);
  error = signal('');

  setStyle(start: StartImpl, style: string) {
    this.saving.set(start._id);
    this.error.set('');
    const [meeting, event, heat] = [this.meeting(), this.event(), this.heat()];
    this.startService.getStartsByMeetingAndEventAndHeat(meeting, event, heat).pipe(
      switchMap(current => this.startService.setHeatLineup(meeting, event, heat, lineupWithStyle(current ?? [], start._id, style))),
    ).subscribe({
      next: starts => {
        this.saving.set(null);
        this.changed.emit(starts ?? []);
      },
      error: err => {
        this.saving.set(null);
        this.error.set(err?.message ?? String(err ?? ''));
      },
    });
  }
}
