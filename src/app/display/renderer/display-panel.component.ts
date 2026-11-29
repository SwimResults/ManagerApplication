import {ChangeDetectionStrategy, Component, computed, input} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {DisplayModel} from '../model/display-model';
import {SceneConfig} from '../model/display-profile';
import {clockText, countdownTarget, countdownText, imageUrl} from '../functions/display-render.functions';

/** Full-screen scenes without a table: break (title, countdown, clock, next event), message and logo. */
@Component({
  selector: 'sr-display-panel',
  imports: [TranslatePipe],
  templateUrl: './display-panel.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {'[style.--text-scale]': 'scene().textScale ?? 1'},
})
export class DisplayPanelComponent {
  scene = input.required<SceneConfig>();
  model = input.required<DisplayModel>();
  now = input.required<Date>();
  logoUrl = input('');

  image = computed(() => {
    const scene = this.scene();
    if (scene.image) return imageUrl(scene.image);
    return scene.type === 'logo' || scene.showLogo ? this.logoUrl() : '';
  });
  clock = computed(() => clockText(this.now()));
  countdown = computed(() => {
    const scene = this.scene();
    const target = scene.countdownTo ?? this.model().meetingStatus?.until;
    return countdownText(countdownTarget(target, this.now()), this.now());
  });
  /** Next event for the break scene: the known next heat, else the current event. */
  next = computed(() => {
    const model = this.model();
    if (model.next) return {event: model.next.event, heat: model.next.heat.number};
    return model.event ? {event: model.event, heat: model.heat.number} : null;
  });
}
