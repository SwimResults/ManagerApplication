import {ChangeDetectionStrategy, Component, computed, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute} from '@angular/router';
import {map} from 'rxjs';
import {DisplayRendererComponent} from '../renderer/display-renderer.component';
import {DisplayModelService} from '../service/display-model.service';
import {DisplayConfigService} from '../service/display-config.service';
import {createDemoModel, DemoPhase} from '../functions/display-demo.functions';
import {findScene} from '../functions/display-render.functions';
import {findProfile} from '../functions/display-config.functions';

/**
 * Route component of a display window: `#/display` (default profile) or `#/display/<profileId>`.
 * `?demo=<profileId>&lanes=8&scene=results&phase=finished&final=1` renders demo data instead of the live model
 * (development, screenshots). Until the scene engine exists, the scene is `?scene=` or results after a finish.
 */
@Component({
  selector: 'sr-display-window',
  imports: [DisplayRendererComponent],
  template: `<sr-display-renderer [profile]="profile()" [model]="model()" [scene]="scene()"/>`,
  styles: `:host { position: fixed; inset: 0; display: block; background: #000; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayWindowComponent {
  private route = inject(ActivatedRoute);
  private modelService = inject(DisplayModelService);
  private configService = inject(DisplayConfigService);

  private params = toSignal(this.route.paramMap.pipe(map(p => p.get('profileId') ?? undefined)));
  private query = toSignal(this.route.queryParamMap, {requireSync: true});
  private liveModel = toSignal(this.modelService.model, {initialValue: this.modelService.modelValue});
  private config = toSignal(this.configService.config, {initialValue: this.configService.configValue});

  private demo = computed(() => this.query().get('demo'));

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
    });
  });

  private profileId = computed(() => {
    const demo = this.demo();
    const config = this.config();
    if (demo && findProfile(config, demo)) return demo;
    return this.params() ?? config.defaultProfileId;
  });

  scene = computed(() => this.query().get('scene') ?? (this.model().phase === 'finished' ? 'results' : 'live'));

  profile = computed(() => {
    this.config();
    const base = this.configService.resolve(this.profileId());
    const type = findScene(base, this.scene()).type;
    const model = this.model();
    const event = type === 'results' ? (model.result?.eventInfo ?? model.event) : model.event;
    const final = !!event?.isFinal && (type === 'live' || type === 'results');
    return final ? this.configService.resolve(this.profileId(), {final: true}) : base;
  });
}
