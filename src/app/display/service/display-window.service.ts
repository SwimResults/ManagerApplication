import {inject, Injectable, NgZone} from '@angular/core';
import {BehaviorSubject} from 'rxjs';
import {ElectronService} from '../../core/service/electron.service';
import {DisplayConfigService} from './display-config.service';
import {findProfile} from '../functions/display-config.functions';
import {
  assignmentFor, assignmentsToRestore, defaultScreenId, DisplayScreen, OpenDisplayWindow, upsertAssignment
} from '../functions/display-window.functions';

export interface OpenDisplayOptions {
  profileId: string;
  screenId?: number;
  fullscreen?: boolean;
}

/**
 * Display windows (Electron, main window): screens, open windows, open/close, switch profile, identify screens, and
 * the last profile used per screen (config.windows) to suggest and restore. Pixel-mode profiles open as frameless
 * windows at their exact pixel size and position. In the browser, "open" opens a new tab with the display route.
 */
@Injectable({
  providedIn: 'root'
})
export class DisplayWindowService {
  private electron = inject(ElectronService);
  private configService = inject(DisplayConfigService);
  private ngZone = inject(NgZone);

  private screensSubject = new BehaviorSubject<DisplayScreen[]>([]);
  screens = this.screensSubject.asObservable();
  private windowsSubject = new BehaviorSubject<OpenDisplayWindow[]>([]);
  windows = this.windowsSubject.asObservable();

  readonly available = this.electron.isElectron;

  constructor() {
    const ipc = this.ipc();
    if (!ipc) return;
    ipc.on('display:windows-changed', () => void this.refreshWindows());
    ipc.on('display:screens-changed', () => void this.refreshScreens());
    void this.refreshScreens();
    void this.refreshWindows();
  }

  get screensValue(): DisplayScreen[] {
    return this.screensSubject.value;
  }

  get windowsValue(): OpenDisplayWindow[] {
    return this.windowsSubject.value;
  }

  defaultScreenId(): number | undefined {
    return defaultScreenId(this.screensValue, this.windowsValue);
  }

  /** Last profile/fullscreen used on a screen. */
  lastAssignment(screenId: number | undefined) {
    return assignmentFor(this.configService.configValue.windows, screenId);
  }

  restorable() {
    const config = this.configService.configValue;
    return assignmentsToRestore(config.windows, this.screensValue, this.windowsValue, id => !!findProfile(config, id));
  }

  async open(options: OpenDisplayOptions): Promise<boolean> {
    const profile = this.configService.resolve(options.profileId);
    const ipc = this.ipc();
    if (!ipc) {
      window.open(`#/display/${encodeURIComponent(profile.id)}`, '_blank');
      return true;
    }
    const pixel = profile.canvas.pixel?.enabled ? profile.canvas.pixel : undefined;
    const screenId = options.screenId ?? this.defaultScreenId();
    const result = await ipc.invoke('window:create-display', {
      profileId: profile.id,
      screenId,
      fullscreen: !!options.fullscreen,
      title: `SwimResults – ${profile.name}`,
      pixel: pixel ? {width: pixel.width, height: pixel.height, x: pixel.x, y: pixel.y} : undefined,
    });
    if (result?.success && screenId !== undefined) {
      const config = this.configService.configValue;
      await this.configService.save({
        ...config,
        windows: upsertAssignment(config.windows, {screenId, profileId: profile.id, fullscreen: !!options.fullscreen}),
      });
    }
    await this.refreshWindows();
    return !!result?.success;
  }

  /** Opens the remembered displays of all connected screens that have none open. */
  async restore(): Promise<number> {
    const assignments = this.restorable();
    for (const a of assignments) await this.open({profileId: a.profileId, screenId: a.screenId, fullscreen: a.fullscreen});
    return assignments.length;
  }

  async close(windowId: number) {
    await this.ipc()?.invoke('display:close-window', windowId);
  }

  async setProfile(windowId: number, profileId: string) {
    const profile = this.configService.resolve(profileId);
    const window = this.windowsValue.find(w => w.windowId === windowId);
    // pixel windows have the profile's size and position: reopen instead of switching
    if (window && (window.pixel || profile.canvas.pixel?.enabled)) {
      await this.close(windowId);
      await this.open({profileId, screenId: window.screenId, fullscreen: window.fullscreen});
      return;
    }
    await this.ipc()?.invoke('display:set-window-profile', {windowId, profileId, title: `SwimResults – ${profile.name}`});
  }

  async identifyScreens() {
    await this.ipc()?.invoke('display:identify-screens');
  }

  private async refreshScreens() {
    try {
      const screens: DisplayScreen[] = await this.ipc()!.invoke('display:list-screens');
      this.ngZone.run(() => this.screensSubject.next(screens ?? []));
    } catch (error) {
      console.warn('[DisplayWindowService] Listing screens failed:', error);
    }
  }

  private async refreshWindows() {
    const ipc = this.ipc();
    if (!ipc) return;
    try {
      const windows: OpenDisplayWindow[] = await ipc.invoke('display:list-windows');
      this.ngZone.run(() => this.windowsSubject.next(windows ?? []));
    } catch (error) {
      console.warn('[DisplayWindowService] Listing windows failed:', error);
    }
  }

  private ipc() {
    return this.electron.isElectron && this.electron.ipcRenderer ? this.electron.ipcRenderer : null;
  }
}
