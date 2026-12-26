import {Component, inject, ChangeDetectionStrategy} from '@angular/core';
import {MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef, MatDialogTitle} from '@angular/material/dialog';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {
  formatReleaseDate, groupItems, NEXT_VERSION, parseAppVersion, ReleaseEntry, ReleaseNoteGroup, ReleaseNoteLang, textIn
} from '../../../core/release-notes/release-notes.functions';

export interface ReleaseNotesDialogData {
  entries: ReleaseEntry[];
  lang: ReleaseNoteLang;
  /** Running app version, e.g. `1.1.0` or `1.2.0-dev4`; null when unknown (browser). */
  appVersion: string | null;
  /** `new`: shown once after an update; `history`: opened from the status bar. */
  mode: 'new' | 'history';
}

interface EntryView {
  version: string;
  isNext: boolean;
  date: string;
  summary: string;
  groups: ReleaseNoteGroup[];
}

@Component({
  selector: 'sr-release-notes-dialog',
  imports: [MatDialogTitle, MatDialogContent, MatDialogActions, MatIcon, TranslatePipe],
  templateUrl: './release-notes-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './release-notes-dialog.component.scss'
})
export class ReleaseNotesDialogComponent {
  dialogRef = inject<MatDialogRef<ReleaseNotesDialogComponent>>(MatDialogRef);
  data = inject<ReleaseNotesDialogData>(MAT_DIALOG_DATA);

  readonly entries: EntryView[] = this.data.entries.map(e => ({
    version: e.version,
    isNext: e.version === NEXT_VERSION,
    date: formatReleaseDate(e.date, this.data.lang),
    summary: textIn(e.summary, this.data.lang),
    groups: groupItems(e, this.data.lang),
  }));

  /** The dev version for the `next` heading, e.g. `1.2.0-dev4`. */
  readonly devVersion = parseAppVersion(this.data.appVersion)?.dev ? this.data.appVersion : null;
}
