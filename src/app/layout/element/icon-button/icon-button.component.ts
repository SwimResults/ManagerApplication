import {Component, EventEmitter, Input, Output, ChangeDetectionStrategy} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {RouterLink, RouterLinkActive} from '@angular/router';
import {MatTooltip} from '@angular/material/tooltip';

@Component({
  selector: 'app-icon-button',
  imports: [
    MatIcon,
    RouterLinkActive,
    RouterLink,
    MatTooltip
  ],
  templateUrl: './icon-button.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './icon-button.component.scss'
})
export class IconButtonComponent {
  @Input() icon: string = "dashboard";
  @Input() btnRouterLink?: string;
  @Input() tooltip?: string;
  @Input() label?: string;

  @Output() btnClicked = new EventEmitter<PointerEvent>();

  onClick($event: PointerEvent) {
    this.btnClicked.emit($event);
  }
}
