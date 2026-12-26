import {Component, Input, ChangeDetectionStrategy} from '@angular/core';
import {MatIcon} from '@angular/material/icon';

export enum StatusBarStatus {
  SUCCESS = "success",
  ERROR = "error",
  WARNING = "warning",
  INFO = "info",
  UNKNOWN = "unknown",
}

@Component({
  selector: 'app-status-bar-element',
  imports: [MatIcon],
  templateUrl: './status-bar-element.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './status-bar-element.component.scss'
})
export class StatusBarElementComponent {
  @Input() text: string = "";
  @Input() status?: StatusBarStatus;
  @Input() icon?: string;

  /** Icon for the status when no explicit icon is given. */
  get stateIcon(): string | undefined {
    switch (this.status) {
      case StatusBarStatus.SUCCESS: return 'check';
      case StatusBarStatus.ERROR: return 'close';
      case StatusBarStatus.WARNING: return 'warning';
      case StatusBarStatus.INFO: return 'sync';
      case StatusBarStatus.UNKNOWN: return 'remove';
      default: return undefined;
    }
  }
}
