import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {DisplayModel} from '../model/display-model';
import {DisplayProfile, SceneId} from '../model/display-profile';
import {currentScene, SceneDecision, SceneOverrides} from '../functions/display-scene.functions';

/**
 * Manual scene overrides per profile, shared by all windows. The automatic flow is not stored: every window computes
 * it from the shared model (see display-scene.functions.ts), so only the operator's pins travel over IPC
 * (display:set-scene → main → display:scene-changed → display:get-scenes). Browser: in memory.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplaySceneService {
  private electron = inject(ElectronService);
  private ngZone = inject(NgZone);

  private overridesSubject = new BehaviorSubject<SceneOverrides>({});
  overrides = this.overridesSubject.asObservable();

  get overridesValue(): SceneOverrides {
    return this.overridesSubject.value;
  }

  constructor() {
    const ipc = this.ipc();
    if (!ipc) return;
    ipc.on('display:scene-changed', () => void this.fetch());
    void this.fetch();
  }

  decide(model: DisplayModel, profile: DisplayProfile, now: Date): SceneDecision {
    return currentScene(model, profile, this.overridesValue[profile.id], now);
  }

  /** Pins a scene for all displays using this profile. */
  setManual(profileId: string, scene: SceneId) {
    this.apply(profileId, scene);
  }

  /** Back to the automatic flow. */
  setAuto(profileId: string) {
    this.apply(profileId, null);
  }

  private apply(profileId: string, scene: SceneId | null) {
    const next = {...this.overridesValue};
    if (scene) next[profileId] = {scene, since: new Date().toISOString()};
    else delete next[profileId];
    this.overridesSubject.next(next);
    this.ipc()?.invoke('display:set-scene', {profileId, scene})
      .catch((error: unknown) => console.error('[DisplaySceneService] Setting the scene failed:', error));
  }

  private async fetch() {
    try {
      const overrides: SceneOverrides | null = await this.ipc()!.invoke('display:get-scenes');
      this.ngZone.run(() => this.overridesSubject.next(overrides ?? {}));
    } catch (error) {
      console.warn('[DisplaySceneService] Reading the scenes failed:', error);
    }
  }

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
