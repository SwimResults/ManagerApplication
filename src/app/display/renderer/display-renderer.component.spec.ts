import {ComponentFixture, TestBed} from '@angular/core/testing';
import {DisplayRendererComponent} from './display-renderer.component';
import {createDemoModel} from '../functions/display-demo.functions';
import {resolveProfile} from '../functions/display-config.functions';
import {PRESETS} from '../model/display-presets';

describe('DisplayRendererComponent', () => {
  let fixture: ComponentFixture<DisplayRendererComponent>;

  function render(profileId: string, scene: string, phase: 'running' | 'finished' = 'running') {
    fixture = TestBed.createComponent(DisplayRendererComponent);
    fixture.nativeElement.style.cssText = 'display:block;width:1280px;height:720px';
    document.body.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('profile', resolveProfile(PRESETS.find(p => p.id === profileId)!));
    fixture.componentRef.setInput('model', createDemoModel({phase}));
    fixture.componentRef.setInput('scene', scene);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => fixture.nativeElement.remove());

  it('renders the live table with header', () => {
    const element = render('preset-classic-dark', 'live');
    expect(element.querySelectorAll('.srd-row[data-lane]').length).toBe(8);
    expect(element.querySelector('.srd-header')!.textContent).toContain('100m Freistil weiblich');
    expect(element.querySelector('.srd-col-name')!.textContent!.trim()).toBe('Anna Müller');
  });

  it('renders results in rank order with podium classes', () => {
    const element = render('preset-classic-dark', 'results', 'finished');
    const rows = Array.from(element.querySelectorAll<HTMLElement>('.srd-row[data-lane]'));
    expect(rows[0].classList).toContain('srd-p1');
    expect(rows[0].querySelector('.srd-col-rank')!.textContent!.trim()).toBe('1.');
  });

  it('renders panels and blank scenes', () => {
    expect(render('preset-classic-dark', 'break').querySelector('.srd-panel-title')!.textContent).toContain('Pause');
    expect(render('preset-classic-dark', 'blank').querySelector('.srd-header')).toBeNull();
  });
});
