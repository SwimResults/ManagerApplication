import {ChangeDetectionStrategy, Component, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {CommonModule} from '@angular/common';
import {TranslatePipe} from '@ngx-translate/core';
import {AlgeTimePipe} from '../../../core/pipe/alge-time.pipe';
import {DisplayModelService} from '../../../display/service/display-model.service';
import {DisplayLane, DisplayModel} from '../../../display/model/display-model';

/**
 * Display window content. Temporary (display plan step 2): renders the shared DisplayModel with the old layout,
 * to prove the data path (API names, full event name, result order after the finish). Replaced by the
 * configurable renderer in step 4.
 */
@Component({
  selector: 'sr-live-timing-display',
  imports: [CommonModule, AlgeTimePipe, TranslatePipe],
  templateUrl: './live-timing-display.component.html',
  styleUrl: './live-timing-display.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class LiveTimingDisplayComponent {
  private displayModel = inject(DisplayModelService);

  model = toSignal(this.displayModel.model, {initialValue: this.displayModel.modelValue});

  /** Result order after the finish, else lane order; empty lanes left out. */
  rows(model: DisplayModel): DisplayLane[] {
    const lanes = model.phase === 'finished' && model.result ? model.result.lanes : model.lanes;
    return lanes.filter(l => !l.empty);
  }

  stateClass(model: DisplayModel): string {
    switch (model.phase) {
      case 'running': return 'running';
      case 'ready':
      case 'finished': return 'ready';
      default: return 'not-running';
    }
  }
}
