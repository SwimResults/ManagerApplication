import {ComponentFixture, TestBed} from '@angular/core/testing';
import {DisplayControlComponent} from './display-control.component';
import {DisplaySceneService} from '../service/display-scene.service';
import {DEFAULT_PRESET_ID} from '../model/display-presets';
import {DISPLAY_LAST_PROFILE_KEY} from '../service/display-config.service';

describe('DisplayControlComponent', () => {
  let fixture: ComponentFixture<DisplayControlComponent>;
  let scenes: DisplaySceneService;

  beforeEach(() => {
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
    fixture = TestBed.createComponent(DisplayControlComponent);
    scenes = TestBed.inject(DisplaySceneService);
    fixture.detectChanges();
  });

  afterEach(() => {
    scenes.setAuto(DEFAULT_PRESET_ID);
    window.localStorage.removeItem(DISPLAY_LAST_PROFILE_KEY);
  });

  it('starts with the profile used last time, and remembers selections and opened displays', async () => {
    fixture.componentInstance.selectProfile('preset-final');
    fixture.destroy();
    fixture = TestBed.createComponent(DisplayControlComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.profileId()).toBe('preset-final');

    spyOn(window, 'open');
    fixture.componentInstance.selectProfile(DEFAULT_PRESET_ID);
    fixture.componentInstance.openDisplay();
    await new Promise(resolve => setTimeout(resolve));
    fixture.destroy();
    fixture = TestBed.createComponent(DisplayControlComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.profileId()).toBe(DEFAULT_PRESET_ID);
  });

  const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button.scene')) as HTMLButtonElement[];

  it('shows the automatic mode and one button per scene with its key', () => {
    expect(buttons().length).toBe(1 + 8);
    expect(buttons()[0].classList).toContain('active');
    expect(buttons()[2].textContent).toContain('F2');
  });

  it('pins a scene on click and goes back to auto', () => {
    buttons().find(b => b.textContent!.includes('F4'))!.click();
    fixture.detectChanges();
    expect(scenes.overridesValue[DEFAULT_PRESET_ID].scene).toBe('break');
    expect(buttons()[0].classList).not.toContain('active');

    buttons()[0].click();
    expect(scenes.overridesValue[DEFAULT_PRESET_ID]).toBeUndefined();
  });

  it('opens a display in the browser as a new tab', async () => {
    const open = spyOn(window, 'open');
    (fixture.nativeElement.querySelector('[box-actions]') as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve));
    expect(open).toHaveBeenCalledWith('#/display/preset-classic-dark', '_blank');
  });

  it('pins the current scene when switching off auto', () => {
    buttons()[0].click();
    expect(scenes.overridesValue[DEFAULT_PRESET_ID].scene).toBe('live');
  });

  it('handles shortcut keys, but not in inputs', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'F6'}));
    expect(scenes.overridesValue[DEFAULT_PRESET_ID].scene).toBe('logo');
    document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(scenes.overridesValue[DEFAULT_PRESET_ID]).toBeUndefined();

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.dispatchEvent(new KeyboardEvent('keydown', {key: 'F6', bubbles: true}));
    expect(scenes.overridesValue[DEFAULT_PRESET_ID]).toBeUndefined();
    input.remove();
  });
});
