import {TestBed} from '@angular/core/testing';
import {DisplaySceneService} from './display-scene.service';
import {createDemoModel} from '../functions/display-demo.functions';
import {DEFAULT_PROFILE} from '../model/display-presets';

describe('DisplaySceneService (browser)', () => {
  let service: DisplaySceneService;
  beforeEach(() => service = TestBed.inject(DisplaySceneService));

  it('pins and releases a scene per profile', () => {
    const model = createDemoModel({phase: 'running'});
    const now = new Date();
    expect(service.decide(model, DEFAULT_PROFILE, now)).toEqual({scene: 'live', mode: 'auto', reason: 'running'});

    service.setManual(DEFAULT_PROFILE.id, 'break');
    expect(service.overridesValue[DEFAULT_PROFILE.id].scene).toBe('break');
    expect(service.decide(model, DEFAULT_PROFILE, now)).toEqual({scene: 'break', mode: 'manual', reason: 'manual'});
    expect(service.decide(model, {...DEFAULT_PROFILE, id: 'other'}, now).mode).toBe('auto');

    service.setAuto(DEFAULT_PROFILE.id);
    expect(service.overridesValue).toEqual({});
  });
});
