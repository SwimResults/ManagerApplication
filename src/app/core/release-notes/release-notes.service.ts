import {inject, Injectable} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {TranslateService} from '@ngx-translate/core';
import {firstValueFrom} from 'rxjs';
import {ElectronService} from '../service/electron.service';
import {DialogService} from '../service/dialog/dialog.service';
import {isDisplayWindow} from '../../display/service/display-data.service';
import {
  historyEntries, notesToShow, parseAppVersion, parseReleaseNotes, ReleaseEntry, releaseNoteLang, seenKey
} from './release-notes.functions';

/** localStorage key: the version whose notes were last shown (`1.1.0`, or `dev:1.2.0` for dev builds). */
export const RELEASE_NOTES_SEEN_KEY = 'releaseNotesSeen';

/**
 * Release notes from the bundled `release-notes.json`: shows the notes of a new version once on start (main window
 * only) and opens the history from the status bar.
 */
@Injectable({
  providedIn: 'root'
})
export class ReleaseNotesService {
  private http = inject(HttpClient);
  private electron = inject(ElectronService);
  private dialogs = inject(DialogService);
  private translate = inject(TranslateService);

  private releases?: Promise<ReleaseEntry[]>;
  private started = false;

  /** All entries of the bundled file; empty if it is missing or broken. */
  load(): Promise<ReleaseEntry[]> {
    this.releases ??= firstValueFrom(this.http.get<unknown>('./release-notes.json'))
      .then(parseReleaseNotes)
      .catch(err => {
        console.warn('[ReleaseNotesService] release-notes.json not loaded:', err);
        return [];
      });
    return this.releases;
  }

  /** On app start: shows the notes of a new version once and remembers them as seen when the dialog is closed. */
  async showOnStart(): Promise<void> {
    if (this.started || (this.electron.isElectron && isDisplayWindow())) return;
    this.started = true;
    const version = await this.electron.getAppVersion();
    const key = seenKey(version);
    if (!key) return;
    const entries = notesToShow(version, readSeen(), await this.load());
    if (!entries.length) return;
    this.dialogs.openReleaseNotes({entries, lang: this.lang(), appVersion: version, mode: 'new'})
      .subscribe(() => writeSeen(key));
  }

  /** All notes up to the running version (plus the upcoming ones in dev builds). */
  async openHistory(): Promise<void> {
    const version = await this.electron.getAppVersion();
    const appVersion = parseAppVersion(version) ? version : null;
    const entries = historyEntries(appVersion, await this.load());
    this.dialogs.openReleaseNotes({entries, lang: this.lang(), appVersion, mode: 'history'});
  }

  private lang() {
    return releaseNoteLang(this.translate.currentLang() || this.translate.getFallbackLang());
  }
}

function readSeen(): string | null {
  try {
    return window.localStorage.getItem(RELEASE_NOTES_SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(key: string) {
  try {
    window.localStorage.setItem(RELEASE_NOTES_SEEN_KEY, key);
  } catch {
    // no storage: shown again next time, which is harmless
  }
}
