import {ChangeDetectionStrategy, Component, computed, inject, input} from '@angular/core';
import {toObservable, toSignal} from '@angular/core/rxjs-interop';
import {switchMap} from 'rxjs';
import {DatePipe} from '@angular/common';
import {TranslateModule, TranslateService} from '@ngx-translate/core';
import {MatTooltip} from '@angular/material/tooltip';
import {KindSyncStatus, MeetingSettingsSyncService, SyncStatus} from './meeting-settings-sync.service';

const VARIANT: Record<SyncStatus, string> = {
  'synced': 'success',
  'syncing': 'info',
  'local-only': '',
  'offline': 'warning',
  'conflict': 'warning',
  'error': 'danger',
};

/** Server sync state of one settings kind of the current meeting, as a status badge with details in the tooltip. */
@Component({
  selector: 'sr-settings-sync-status',
  imports: [TranslateModule, MatTooltip],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DatePipe],
  template: `
    <span class="status-badge" [class]="variant()" [matTooltip]="tooltip()" matTooltipClass="sr-multiline-tooltip">
      {{ 'SETTINGS_SYNC.STATUS.' + key() | translate }}
    </span>
  `,
  styles: `:host { display: inline-flex; }`,
})
export class SettingsSyncStatusComponent {
  private sync = inject(MeetingSettingsSyncService);
  private translate = inject(TranslateService);
  private datePipe = inject(DatePipe);

  kind = input.required<string>();

  private state = toSignal(toObservable(this.kind).pipe(switchMap(kind => this.sync.status(kind))),
    {initialValue: {status: 'local-only'} as KindSyncStatus});

  key = computed(() => this.state().status.toUpperCase().replace('-', '_'));
  variant = computed(() => 'status-badge ' + VARIANT[this.state().status]);

  tooltip = computed(() => {
    const s = this.state();
    const t = (key: string, params?: object) => this.translate.instant('SETTINGS_SYNC.' + key, params);
    const lines = [t('HINT.' + this.key())];
    if (s.updatedAt) {
      lines.push(t(s.updatedByMe ? 'UPDATED_BY_ME' : 'UPDATED_BY_OTHER', {time: this.time(s.updatedAt)}));
    }
    if (s.lastSyncedAt) lines.push(t('LAST_SYNC', {time: this.time(s.lastSyncedAt)}));
    if (s.pending && s.status !== 'syncing') lines.push(t('PENDING'));
    if (s.warnings?.length) lines.push(t('WARNINGS'), ...s.warnings.map(w => '• ' + w));
    if (s.message) lines.push(s.message);
    return lines.join('\n');
  });

  private time(iso: string): string {
    return this.datePipe.transform(iso, 'dd.MM.yyyy HH:mm:ss') ?? iso;
  }
}
