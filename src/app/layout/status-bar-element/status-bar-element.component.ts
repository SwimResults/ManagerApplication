import {Component, Input} from '@angular/core';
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
  styleUrl: './status-bar-element.component.scss'
})
export class StatusBarElementComponent {
  @Input() text: string = "";
  @Input() status?: StatusBarStatus;
  @Input() icon?: string;
}
