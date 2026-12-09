import {ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {DisplayRendererComponent} from '../renderer/display-renderer.component';
import {DisplayProfile} from '../model/display-profile';
import {createDemoModel, DemoPhase, simulateRace} from '../functions/display-demo.functions';
import {aspectRatio, findScene} from '../functions/display-render.functions';
import {applyFinalOverrides} from '../functions/display-config.functions';
import {currentScene, sceneLabel, selectableScenes} from '../functions/display-scene.functions';

type FrameAspect = 'profile' | '16:9' | '4:3' | '21:9' | '3:1' | '1:1';
const FRAME_RATIOS: Record<Exclude<FrameAspect, 'profile'>, number> = {'16:9': 16 / 9, '4:3': 4 / 3, '21:9': 21 / 9, '3:1': 3, '1:1': 1};

/**
 * Live preview of a profile with demo data: frame aspect ratio, lane count, scene (or the automatic flow), phase,
 * final, and a simulated race (time lapse) that runs through start, splits, finish, results and next heat.
 * Pixel-mode profiles are shown at their pixel size, zoomed by an integer factor.
 */
@Component({
  selector: 'sr-display-preview',
  imports: [FormsModule, MatIcon, TranslatePipe, GroupBoxComponent, DisplayRendererComponent],
  templateUrl: './display-preview.component.html',
  styleUrl: './display-preview.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayPreviewComponent {
  profile = input.required<DisplayProfile>();

  frame = signal<FrameAspect>('profile');
  lanes = signal(8);
  scene = signal<string>('auto');
  phase = signal<DemoPhase>('running');
  final = signal(false);
  zoom = signal(2);
  simulatingSince = signal<number | null>(null);
  private now = signal(Date.now());

  readonly frames: FrameAspect[] = ['profile', '16:9', '4:3', '21:9', '3:1', '1:1'];
  readonly laneCounts = [4, 6, 8, 10];
  readonly phases: DemoPhase[] = ['ready', 'running', 'finished'];

  scenes = computed(() => selectableScenes(this.profile()).map(s => ({id: s.id, label: sceneLabel(s)})));
  pixel = computed(() => this.profile().canvas.pixel?.enabled ? this.profile().canvas.pixel! : null);

  private simulation = computed(() => {
    const since = this.simulatingSince();
    if (since === null) return null;
    const automation = this.profile().automation;
    const after = (automation.resultsSeconds + (typeof automation.nextHeatUntil === 'number' ? automation.nextHeatUntil : 8)) * 1000;
    return simulateRace(this.now() - since, {lanes: this.lanes(), final: this.final()}, after);
  });

  model = computed(() => this.simulation()?.model
    ?? createDemoModel({lanes: this.lanes(), phase: this.phase(), final: this.final()}));

  shownScene = computed(() => {
    const chosen = this.scene();
    if (chosen !== 'auto') return chosen;
    const model = this.model();
    // static demo: look at it a moment after the finish, so "auto" shows the results
    const now = this.simulation()?.now ?? (model.timeline.finishedAt ? new Date(Date.parse(model.timeline.finishedAt) + 1000) : new Date());
    return currentScene(model, this.profile(), undefined, now).scene;
  });

  shownProfile = computed(() => {
    let profile = this.profile();
    const type = findScene(profile, this.shownScene()).type;
    if (this.model().event?.isFinal && (type === 'live' || type === 'results')) profile = applyFinalOverrides(profile);
    const pixel = profile.canvas.pixel;
    // the preview draws the pixel area at its origin
    if (pixel?.enabled && (pixel.x || pixel.y)) profile = {...profile, canvas: {...profile.canvas, pixel: {...pixel, x: 0, y: 0}}};
    return profile;
  });

  frameRatio = computed(() => {
    const frame = this.frame();
    return frame === 'profile' ? (aspectRatio(this.profile()) ?? 16 / 9) : FRAME_RATIOS[frame];
  });

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 100);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      if (this.simulation()?.done) this.simulatingSince.set(null);
    });
  }

  toggleSimulation() {
    this.simulatingSince.set(this.simulatingSince() === null ? Date.now() : null);
    if (this.simulatingSince() !== null) this.scene.set('auto');
  }
}
