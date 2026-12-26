import {Component, Input, ChangeDetectionStrategy} from '@angular/core';
import {MatIcon} from '@angular/material/icon';

export interface HeadingButton {
    label: string;
    icon: string;
    clickCallback?: () => void;
}

@Component({
  selector: 'sr-heading-row',
    imports: [
        MatIcon
    ],
  templateUrl: './heading-row.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './heading-row.component.scss'
})
export class HeadingRowComponent {
    @Input() heading: string = "";
    @Input() buttons: HeadingButton[] = [];
}
