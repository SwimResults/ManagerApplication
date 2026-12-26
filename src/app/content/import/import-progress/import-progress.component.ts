import {TranslatePipe} from '@ngx-translate/core';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import {MatProgressBar} from '@angular/material/progress-bar';

import {ProgressEvent} from '@swimresults/angular';

@Component({
  selector: 'sr-import-progress',
  imports: [MatProgressBar, TranslatePipe],
  templateUrl: './import-progress.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './import-progress.component.scss'
})
export class ImportProgressComponent {
  @Input() progress: ProgressEvent | null = null;

  getPercentage(): number {
    if (!this.progress) return 0;
    // Handle both formats: Go sends 'progress' (0-100), alternative might have 'percentage'
    return Math.floor((this.progress.percentage || this.progress.progress || 0) * 1000) / 1000;
  }

  getMessage(): string {
    if (!this.progress) return '';
    return this.progress.message || '';
  }
}
