import {ComponentFixture, TestBed} from '@angular/core/testing';
import {DisplayPreviewComponent} from './display-preview.component';
import {resolveProfile} from '../functions/display-config.functions';
import {DEFAULT_PROFILE, PRESETS} from '../model/display-presets';

describe('DisplayPreviewComponent', () => {
  let fixture: ComponentFixture<DisplayPreviewComponent>;
  let component: DisplayPreviewComponent;

  beforeEach(() => {
    fixture = TestBed.createComponent(DisplayPreviewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('profile', DEFAULT_PROFILE);
    fixture.detectChanges();
  });

  it('shows the automatic scene of the demo phase', () => {
    expect(component.shownScene()).toBe('live');
    component.phase.set('finished');
    expect(component.shownScene()).toBe('results');
    component.scene.set('break');
    expect(component.shownScene()).toBe('break');
  });

  it('applies final overrides for finals', () => {
    component.final.set(true);
    expect(component.shownProfile().theme.accent).toBe(DEFAULT_PROFILE.finalOverrides!.theme!.accent!);
  });

  it('draws pixel profiles at their origin and size', () => {
    const pixel = resolveProfile(PRESETS.find(p => p.id === 'preset-led-pixel-384')!);
    fixture.componentRef.setInput('profile', {...pixel, canvas: {...pixel.canvas, pixel: {...pixel.canvas.pixel!, x: 100}}});
    fixture.detectChanges();
    expect(component.shownProfile().canvas.pixel!.x).toBe(0);
    const frame: HTMLElement = fixture.nativeElement.querySelector('.pixel-frame');
    expect(frame.style.width).toBe('768px');
  });

  it('runs and stops a simulation', () => {
    component.toggleSimulation();
    expect(component.simulatingSince()).not.toBeNull();
    expect(component.model().phase).toBe('ready');
    component.toggleSimulation();
    expect(component.simulatingSince()).toBeNull();
  });
});
