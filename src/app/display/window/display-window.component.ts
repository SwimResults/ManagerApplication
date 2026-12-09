import {ChangeDetectionStrategy, Component, computed, DestroyRef, HostListener, inject, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute} from '@angular/router';
import {map} from 'rxjs';
import {DisplayRendererComponent} from '../renderer/display-renderer.component';
import {DisplayModelService} from '../service/display-model.service';
import {DisplayConfigService} from '../service/display-config.service';
import {DisplaySceneService} from '../service/display-scene.service';
import {createDemoModel, DemoPhase} from '../functions/display-demo.functions';
import {findScene} from '../functions/display-render.functions';
import {findProfile} from '../functions/display-config.functions';
import {currentScene, sceneForKey} from '../functions/display-scene.functions';

/**
 * Route component of a display window: `#/display` (default profile) or `#/display/<profileId>`.
 * The scene comes from the scene engine (manual pin or automatic flow); `?scene=` forces one.
 * `?demo=<profileId>&lanes=8&scene=results&phase=finished&final=1` renders demo data instead of the live model
 * (development, screenshots). Shortcut keys (profile.shortcuts, Esc = automatic) set the scene for the profile.
 */
@Component({
  selector: 'sr-display-window',
  imports: [DisplayRendererComponent],
  template: `<sr-display-renderer [profile]="profile()" [model]="model()" [scene]="scene()"/>`,
  styles: `:host { position: fixed; inset: 0; display: block; background: #000; }
    :host(.hide-cursor) { cursor: none; }`,
  host: {'[class.hide-cursor]': 'cursorHidden()'},
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayWindowComponent {
  private route = inject(ActivatedRoute);
  private modelService = inject(DisplayModelService);
  private configService = inject(DisplayConfigService);
  private sceneService = inject(DisplaySceneService);

  private params = toSignal(this.route.paramMap.pipe(map(p => p.get('profileId') ?? undefined)));
  private query = toSignal(this.route.queryParamMap, {requireSync: true});
  private liveModel = toSignal(this.modelService.model, {initialValue: this.modelService.modelValue});
  private config = toSignal(this.configService.config, {initialValue: this.configService.configValue});
  private overrides = toSignal(this.sceneService.overrides, {initialValue: this.sceneService.overridesValue});
  /** Ticks every second for the time-based automatic flow. */
  private now = signal(new Date());
  /** The mouse pointer is hidden 2 s after the last movement. */
  cursorHidden = signal(false);
  private cursorTimer?: ReturnType<typeof setTimeout>;

  private demo = computed(() => this.query().get('demo'));

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 1000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      clearTimeout(this.cursorTimer);
    });
    this.onMouseMove();
  }

  @HostListener('document:mousemove')
  onMouseMove() {
    this.cursorHidden.set(false);
    clearTimeout(this.cursorTimer);
    this.cursorTimer = setTimeout(() => this.cursorHidden.set(true), 2000);
  }

  model = computed(() => {
    const demo = this.demo();
    if (demo === null) return this.liveModel();
    const q = this.query();
    const scene = q.get('scene') ?? 'live';
    const phase = (q.get('phase') as DemoPhase | null) ?? (scene === 'results' ? 'finished' : scene === 'startList' ? 'ready' : 'running');
    return createDemoModel({
      lanes: Number(q.get('lanes') ?? 8),
      firstLane: Number(q.get('firstLane') ?? 1),
      phase,
      final: q.get('final') === '1' || q.get('final') === 'true',
      styles: q.get('styles') === '1',
    });
  });

  profileId = computed(() => {
    const demo = this.demo();
    const config = this.config();
    if (demo && findProfile(config, demo)) return demo;
    return this.params() ?? config.defaultProfileId;
  });

  private baseProfile = computed(() => {
    this.config();
    return this.configService.resolve(this.profileId());
  });

  scene = computed(() => {
    const forced = this.query().get('scene');
    if (forced) return forced;
    const profile = this.baseProfile();
    return currentScene(this.model(), profile, this.overrides()[profile.id], this.now()).scene;
  });

  profile = computed(() => {
    const base = this.baseProfile();
    const type = findScene(base, this.scene()).type;
    const model = this.model();
    const event = type === 'results' ? (model.result?.eventInfo ?? model.event) : model.event;
    const final = !!event?.isFinal && (type === 'live' || type === 'results');
    let profile = final ? this.configService.resolve(this.profileId(), {final: true}) : base;
    // a pixel window is already placed at the pixel area's position: draw at its origin
    const pixel = profile.canvas.pixel;
    if (this.query().get('pixelWindow') === '1' && pixel?.enabled) {
      profile = {...profile, canvas: {...profile.canvas, pixel: {...pixel, x: 0, y: 0}}};
    }
    return profile;
  });

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    const profile = this.baseProfile();
    const scene = sceneForKey(profile, event);
    if (!scene) return;
    event.preventDefault();
    if (scene === 'auto') this.sceneService.setAuto(profile.id);
    else this.sceneService.setManual(profile.id, scene);
  }
}
