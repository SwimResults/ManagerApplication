import {booleanAttribute, ChangeDetectionStrategy, Component, computed, DestroyRef, effect, HostListener, inject, input, signal} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {ElectronService} from '../../core/service/electron.service';
import {DisplayConfigService} from '../service/display-config.service';
import {DisplayModelService} from '../service/display-model.service';
import {DisplaySceneService} from '../service/display-scene.service';
import {DisplayWindowService} from '../service/display-window.service';
import {allProfiles} from '../functions/display-config.functions';
import {currentScene, sceneForKey, sceneLabel, selectableScenes, shortcutFor} from '../functions/display-scene.functions';

/**
 * Display control for the operator: open a display window, see the current scene (automatic or pinned) and switch
 * scenes for a profile. Shortcut keys of the profile work in this window while the panel is shown (not in form
 * fields or dialogs); Esc returns to the automatic flow. `compact` hides the profile selection.
 */
@Component({
  selector: 'sr-display-control',
  imports: [GroupBoxComponent, FormsModule, MatIcon, TranslatePipe],
  templateUrl: './display-control.component.html',
  styleUrl: './display-control.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayControlComponent {
  compact = input(false, {transform: booleanAttribute});
  /** Preselects this profile (e.g. the one edited on the settings page); the user can still pick another. */
  profileIdInput = input<string | undefined>(undefined, {alias: 'profileId'});

  private electron = inject(ElectronService);
  private configService = inject(DisplayConfigService);
  private sceneService = inject(DisplaySceneService);
  windowService = inject(DisplayWindowService);

  private config = toSignal(this.configService.config, {initialValue: this.configService.configValue});
  private model = toSignal(inject(DisplayModelService).model, {initialValue: inject(DisplayModelService).modelValue});
  private overrides = toSignal(this.sceneService.overrides, {initialValue: this.sceneService.overridesValue});
  private now = signal(new Date());
  /** Starts with the profile last used on this PC for the meeting (unless the host passes one). */
  private selectedId = signal<string | null>(this.configService.lastProfileId() ?? null);

  readonly isElectron = this.electron.isElectron;

  screens = toSignal(this.windowService.screens, {initialValue: this.windowService.screensValue});
  windows = toSignal(this.windowService.windows, {initialValue: this.windowService.windowsValue});
  /** Screen chosen for the next window; undefined = suggestion (a free secondary screen). */
  private chosenScreen = signal<number | undefined>(undefined);
  screenId = computed(() => {
    const chosen = this.chosenScreen();
    const screens = this.screens();
    if (chosen !== undefined && screens.some(s => s.id === chosen)) return chosen;
    this.windows();
    return this.windowService.defaultScreenId();
  });
  /** null = use the last setting for the chosen screen. */
  private chosenFullscreen = signal<boolean | null>(null);
  fullscreen = computed(() => {
    const chosen = this.chosenFullscreen();
    if (chosen !== null) return chosen;
    this.config();
    return this.windowService.lastAssignment(this.screenId())?.fullscreen ?? this.screens().length > 1;
  });
  restorable = computed(() => {
    this.config();
    this.screens();
    this.windows();
    return this.windowService.restorable().length;
  });

  profiles = computed(() => allProfiles(this.config()).map(p => ({id: p.id, name: p.name})));
  profileId = computed(() => {
    const selected = this.selectedId();
    if (selected && this.profiles().some(p => p.id === selected)) return selected;
    // e.g. another meeting selected: its last used profile, else its default
    return this.configService.lastProfileId() ?? this.config().defaultProfileId;
  });
  profile = computed(() => {
    this.config();
    return this.configService.resolve(this.profileId());
  });
  decision = computed(() => currentScene(this.model(), this.profile(), this.overrides()[this.profile().id], this.now()));
  scenes = computed(() => {
    const profile = this.profile();
    return selectableScenes(profile).map(scene => ({id: scene.id, label: sceneLabel(scene), key: shortcutFor(profile, scene.id)}));
  });
  currentLabel = computed(() => this.scenes().find(s => s.id === this.decision().scene)?.label ?? {text: this.decision().scene});
  /** Seconds until the automatic flow switches, if time based. */
  remaining = computed(() => {
    const until = this.decision().until;
    return until ? Math.max(0, Math.ceil((until - this.now().getTime()) / 1000)) : null;
  });

  constructor() {
    const timer = setInterval(() => this.now.set(new Date()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      const id = this.profileIdInput();
      if (id) this.selectedId.set(id);
    });
  }

  selectProfile(id: string) {
    this.selectedId.set(id);
    this.configService.rememberProfile(id);
  }

  select(sceneId: string) {
    this.sceneService.setManual(this.profile().id, sceneId);
  }

  /** Auto → pin the scene shown now; manual → back to auto. */
  toggleAuto() {
    const decision = this.decision();
    if (decision.mode === 'manual') this.sceneService.setAuto(this.profile().id);
    else this.sceneService.setManual(this.profile().id, decision.scene);
  }

  setScreen(id: number) {
    this.chosenScreen.set(id);
    this.chosenFullscreen.set(null);
    // suggest the profile last used on that screen
    const last = this.windowService.lastAssignment(id);
    if (last && this.profiles().some(p => p.id === last.profileId)) this.selectedId.set(last.profileId);
  }

  setFullscreen(on: boolean) {
    this.chosenFullscreen.set(on);
  }

  openDisplay() {
    this.configService.rememberProfile(this.profile().id);
    void this.windowService.open({profileId: this.profile().id, screenId: this.screenId(), fullscreen: this.fullscreen()});
  }

  profileName(id: string | null): string {
    return this.profiles().find(p => p.id === id)?.name ?? id ?? '';
  }

  screenName(id: number): string {
    return this.screens().find(s => s.id === id)?.label ?? '';
  }

  switchProfile(windowId: number, profileId: string) {
    void this.windowService.setProfile(windowId, profileId);
  }

  closeWindow(windowId: number) {
    void this.windowService.close(windowId);
  }

  identify() {
    void this.windowService.identifyScreens();
  }

  restore() {
    void this.windowService.restore();
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent) {
    // dialogs and menus have their own keys (Esc closes them)
    if (document.querySelector('.cdk-overlay-container .cdk-overlay-pane')) return;
    const scene = sceneForKey(this.profile(), event);
    if (!scene) return;
    event.preventDefault();
    if (scene === 'auto') this.sceneService.setAuto(this.profile().id);
    else this.select(scene);
  }
}
