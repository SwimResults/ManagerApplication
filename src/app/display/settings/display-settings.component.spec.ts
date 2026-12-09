import {ComponentFixture, TestBed} from '@angular/core/testing';
import {DisplaySettingsComponent} from './display-settings.component';
import {DISPLAY_CONFIG_STORAGE_KEY, DISPLAY_LAST_PROFILE_KEY, DisplayConfigService} from '../service/display-config.service';
import {DEFAULT_PRESET_ID} from '../model/display-presets';

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

describe('DisplaySettingsComponent', () => {
  let fixture: ComponentFixture<DisplaySettingsComponent>;
  let component: DisplaySettingsComponent;
  let config: DisplayConfigService;

  beforeEach(async () => {
    window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY);
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
    config = TestBed.inject(DisplayConfigService);
    await config.whenLoaded();
    fixture = TestBed.createComponent(DisplaySettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
    window.localStorage.removeItem(DISPLAY_CONFIG_STORAGE_KEY);
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
  });

  it('opens with the profile used last time', () => {
    component.select('preset-final');
    fixture.destroy();
    fixture = TestBed.createComponent(DisplaySettingsComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.stored().id).toBe('preset-final');
  });

  it('shows the default preset read-only', () => {
    expect(component.stored().id).toBe(DEFAULT_PRESET_ID);
    expect(component.isPreset()).toBeTrue();
    const fieldset: HTMLFieldSetElement = fixture.nativeElement.querySelector('fieldset');
    expect(fieldset.disabled).toBeTrue();
    component.patch(['theme', 'accent'], '#ff0000');
    expect(component.working().theme.accent).not.toBe('#ff0000');
  });

  it('duplicates, edits with a debounced save as diff, and undoes', async () => {
    await component.duplicate();
    fixture.detectChanges();
    const id = component.stored().id;
    expect(component.isPreset()).toBeFalse();
    expect(component.stored().basedOn).toBe(DEFAULT_PRESET_ID);

    component.patch(['theme', 'accent'], '#ff0000');
    component.patchNumber(['canvas', 'scale'], '1.2');
    component.patchNumber(['canvas', 'minRows'], 'abc');
    expect(config.configValue.profiles.find(p => p.id === id)!.theme).toBeUndefined();
    await wait(250);
    const saved = config.configValue.profiles.find(p => p.id === id)!;
    expect(saved.theme).toEqual({accent: '#ff0000'});
    expect(saved.canvas).toEqual({scale: 1.2});
    expect(component.history().length).toBe(1);

    component.undo();
    await wait(10);
    expect(config.configValue.profiles.find(p => p.id === id)!.theme).toBeUndefined();
    expect(component.working().theme.accent).toBe('#00d9ff');
  });

  it('keeps scene edits after saving', async () => {
    await component.duplicate();
    fixture.detectChanges();
    const id = component.stored().id;
    const index = component.working().scenes.findIndex(s => s.id === 'break');
    component.patch(['scenes', index, 'title'], 'Mittagspause');
    component.patch(['scenes', index, 'showClock'], false);
    await wait(300);
    fixture.detectChanges();

    expect(config.configValue.profiles.find(p => p.id === id)!.scenes).toEqual([{id: 'break', title: 'Mittagspause', showClock: false}]);
    const scene = component.working().scenes[index];
    expect(scene.title).toBe('Mittagspause');
    expect(scene.showClock).toBeFalse();
  });

  it('edits columns, scenes and shortcuts', async () => {
    await component.duplicate();
    fixture.detectChanges();
    const columns = component.working().table.columns.length;
    component.removeColumn(0);
    expect(component.working().table.columns.length).toBe(columns - 1);

    const name = component.working().table.columns.findIndex(c => c.id === 'name');
    component.toggleColumnScene(name, 'results', false);
    expect(component.working().table.columns[name].showIn).toEqual(['live', 'nextHeat', 'startList']);
    component.toggleColumnScene(name, 'results', true);
    expect(component.working().table.columns[name].showIn).toBeUndefined();
    const rank = component.working().table.columns.findIndex(c => c.id === 'rank');
    component.toggleColumnScene(rank, 'results', false);
    expect(component.working().table.columns[rank].showIn).toEqual(['results']);

    component.setShortcut('logo', 'F1');
    expect(component.working().shortcuts['F1']).toBe('logo');
    expect(component.shortcutOf('live')).toBe('');
    expect(component.shortcutOf('logo')).toBe('F1');

    const select = document.createElement('select');
    select.innerHTML = '<option value=""></option><option value="message">m</option>';
    select.value = 'message';
    component.addScene(select);
    const custom = component.working().scenes[component.working().scenes.length - 1];
    expect(custom.type).toBe('message');
    component.setShortcut(custom.id, 'F9');
    component.removeScene(component.working().scenes.length - 1);
    expect(component.working().shortcuts['F9']).toBeUndefined();
  });

  it('creates, sets default and deletes profiles (with confirmation)', async () => {
    await component.newProfile();
    fixture.detectChanges();
    const id = component.stored().id;
    expect(component.stored().name).toBe('DISPLAY.SETTINGS.NEW_NAME');
    component.setDefault();
    await wait(10);
    expect(config.configValue.defaultProfileId).toBe(id);

    await component.delete();
    expect(component.confirmDelete()).toBeTrue();
    expect(config.configValue.profiles.length).toBe(1);
    await component.delete();
    fixture.detectChanges();
    expect(config.configValue.profiles.length).toBe(0);
    expect(component.stored().id).toBe(DEFAULT_PRESET_ID);
  });
});
