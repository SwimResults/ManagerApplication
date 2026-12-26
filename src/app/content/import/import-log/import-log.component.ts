import {TranslatePipe} from '@ngx-translate/core';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

import {MatIcon} from '@angular/material/icon';
import {LogEvent} from '@swimresults/angular';

@Component({
  selector: 'sr-import-log',
  imports: [MatIcon, TranslatePipe],
  templateUrl: './import-log.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './import-log.component.scss'
})
export class ImportLogComponent {
  @Input() logs: LogEvent[] = [];

  getLogIcon(level: string): string {
    switch (level.toLowerCase()) {
      case 'error': return 'error';
      case 'warning': return 'warning';
      case 'success': return 'check_circle';
      case 'info':
      default: return 'info';
    }
  }

  getReversedLogs(): LogEvent[] {
    return [...this.logs].reverse();
  }

  trackByIndex(index: number): number {
    return index;
  }

  formatTimestamp(timestamp: string): string {
    if (!timestamp) return '';
    try {
      const date = new Date(timestamp);
      return date.toLocaleTimeString('de-DE', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    } catch (e) {
      return timestamp;
    }
  }
}
