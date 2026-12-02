import {ChangeDetectionStrategy, Component, computed, inject, input, signal} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {switchMap} from 'rxjs';
import {DatePipe} from '@angular/common';
import {TranslateModule} from '@ngx-translate/core';
import {MatIcon} from '@angular/material/icon';
import {KindSyncStatus, MeetingSettingsSyncService} from './meeting-settings-sync.service';

/** Shown while a settings kind is in conflict: load the server's version, or overwrite it with the local one. */
@Component({
  selector: 'sr-settings-sync-conflict',
  imports: [TranslateModule, MatIcon, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state().status === 'conflict' && state().server; as server) {
      <div class="notice warning">
        <mat-icon>sync_problem</mat-icon>
        <div class="body">
          <span>{{ 'SETTINGS_SYNC.CONFLICT.TEXT' | translate: {what: what(), time: (server.updated_at | date: 'dd.MM.yyyy HH:mm')} }}</span>
          <div class="button-row">
            <button (click)="resolve('server')" [disabled]="busy()">{{ 'SETTINGS_SYNC.CONFLICT.TAKE_SERVER' | translate }}</button>
            <button (click)="resolve('mine')" [disabled]="busy()">{{ 'SETTINGS_SYNC.CONFLICT.KEEP_MINE' | translate }}</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: `
    :host { display: block; }
    :host:empty { display: none; }
    .body { display: flex; flex-direction: column; gap: var(--space-2); }
  `,
})
export class SettingsSyncConflictComponent {
  private sync = inject(MeetingSettingsSyncService);

  kind = input.required<string>();
  /** What the settings are, for the text (e.g. "Startlisten-Regeln"). */
  what = input.required<string>();

  state = toSignal(toObservable(this.kind).pipe(switchMap(kind => this.sync.status(kind))),
    {initialValue: {status: 'local-only'} as KindSyncStatus});
  busy = signal(false);

  async resolve(keep: 'server' | 'mine') {
    this.busy.set(true);
    try {
      await this.sync.resolveConflict(this.kind(), keep);
    } finally {
      this.busy.set(false);
    }
  }
}
