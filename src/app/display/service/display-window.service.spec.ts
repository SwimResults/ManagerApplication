import {TestBed} from '@angular/core/testing';
import {DisplayWindowService} from './display-window.service';
import {ElectronService} from '../../core/service/electron.service';
import {DISPLAY_CONFIG_STORAGE_KEY, DisplayConfigService} from './display-config.service';

/** Fake ipcRenderer that records invocations and answers like main.js. */
function fakeIpc() {
  const calls: {channel: string; args: unknown[]}[] = [];
  const listeners = new Map<string, () => void>();
  let windows: unknown[] = [];
  return {
    calls,
    listeners,
    on: (channel: string, listener: () => void) => listeners.set(channel, listener),
    send: () => {},
    invoke: async (channel: string, ...args: unknown[]) => {
      calls.push({channel, args});
      switch (channel) {
        case 'display:list-screens':
          return [
            {id: 1, index: 1, label: 'Built-in', bounds: {x: 0, y: 0, width: 1440, height: 900}, scaleFactor: 2, primary: true},
            {id: 7, index: 2, label: 'Beamer', bounds: {x: 1440, y: 0, width: 1920, height: 1080}, scaleFactor: 1, primary: false},
          ];
        case 'display:list-windows':
          return windows;
        case 'window:create-display': {
          const options = args[0] as {profileId: string; screenId: number; fullscreen: boolean; pixel?: object};
          windows = [...windows, {windowId: 5, profileId: options.profileId, screenId: options.screenId,
            fullscreen: options.fullscreen, pixel: !!options.pixel, title: ''}];
          return {success: true, windowId: 5};
        }
        case 'display:set-config':
          return {success: true};
        case 'display:get-config':
          return null;
        default:
          return {success: true};
      }
    },
  };
}

describe('DisplayWindowService (Electron)', () => {
  let service: DisplayWindowService;
  let ipc: ReturnType<typeof fakeIpc>;

  beforeEach(async () => {
    ipc = fakeIpc();
    TestBed.configureTestingModule({
      providers: [{provide: ElectronService, useValue: {isElectron: true, ipcRenderer: ipc}}],
    });
    service = TestBed.inject(DisplayWindowService);
    await TestBed.inject(DisplayConfigService).whenLoaded();
    await new Promise(resolve => setTimeout(resolve));
  });

  afterEach(() => window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY));

  it('lists screens and suggests the secondary one', () => {
    expect(service.screensValue.length).toBe(2);
    expect(service.defaultScreenId()).toBe(7);
  });

  it('opens a window on the suggested screen and remembers the profile for it', async () => {
    expect(await service.open({profileId: 'preset-broadcast', fullscreen: true})).toBeTrue();
    const create = ipc.calls.find(c => c.channel === 'window:create-display')!;
    expect(create.args[0]).toEqual(jasmine.objectContaining({profileId: 'preset-broadcast', screenId: 7, fullscreen: true, pixel: undefined}));
    expect(service.lastAssignment(7)).toEqual({screenId: 7, profileId: 'preset-broadcast', fullscreen: true});
    expect(service.windowsValue.length).toBe(1);
    expect(service.restorable()).toEqual([]);
  });

  it('opens pixel profiles with their pixel area', async () => {
    await service.open({profileId: 'preset-led-pixel-384', screenId: 7});
    const create = ipc.calls.find(c => c.channel === 'window:create-display')!;
    expect((create.args[0] as {pixel: object}).pixel).toEqual({width: 384, height: 192, x: 0, y: 0});
  });

  it('switches profiles in place, but reopens pixel windows', async () => {
    await service.open({profileId: 'preset-broadcast', screenId: 7});
    await service.setProfile(5, 'preset-final');
    expect(ipc.calls.some(c => c.channel === 'display:set-window-profile')).toBeTrue();
    await service.setProfile(5, 'preset-led-pixel-384');
    expect(ipc.calls.some(c => c.channel === 'display:close-window')).toBeTrue();
  });
});
