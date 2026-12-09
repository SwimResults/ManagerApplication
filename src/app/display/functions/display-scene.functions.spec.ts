import {autoScene, currentScene, sceneForKey, sceneLabel, selectableScenes, shortcutFor} from './display-scene.functions';
import {createDemoModel} from './display-demo.functions';
import {resolveProfile} from './display-config.functions';
import {DEFAULT_PROFILE} from '../model/display-presets';
import {DisplayModel} from '../model/display-model';
import {DisplayProfile} from '../model/display-profile';

const FINISH = Date.parse('2026-11-29T10:00:00.000Z');
const at = (seconds: number) => new Date(FINISH + seconds * 1000);
const profile = (automation: Partial<DisplayProfile['automation']> = {}, extra: Partial<DisplayProfile> = {}): DisplayProfile =>
  ({...DEFAULT_PROFILE, ...extra, automation: {...DEFAULT_PROFILE.automation, ...automation}});

describe('display scene functions', () => {
  let finished: DisplayModel;
  beforeEach(() => finished = createDemoModel({phase: 'finished'}));

  it('shows live while running', () => {
    expect(autoScene(createDemoModel({phase: 'running'}), DEFAULT_PROFILE, at(5))).toEqual(
      {scene: 'live', mode: 'auto', reason: 'running'});
  });

  it('runs results for N seconds, then the next heat until the start', () => {
    expect(autoScene(finished, DEFAULT_PROFILE, at(3))).toEqual(
      {scene: 'results', mode: 'auto', reason: 'results', until: FINISH + 15000});
    expect(autoScene(finished, DEFAULT_PROFILE, at(16)).scene).toBe('nextHeat');
    expect(autoScene(finished, DEFAULT_PROFILE, at(3600)).scene).toBe('nextHeat');
  });

  it('shows the next heat only for M seconds when configured', () => {
    const p = profile({nextHeatUntil: 30});
    expect(autoScene(finished, p, at(20))).toEqual({scene: 'nextHeat', mode: 'auto', reason: 'nextHeat', until: FINISH + 45000});
    expect(autoScene(finished, p, at(50)).scene).toBe('live');
  });

  it('goes back to live once the timing system shows the next heat', () => {
    const moved = {...finished, heat: {...finished.heat, number: 3}, phase: 'ready' as const};
    expect(autoScene(moved, DEFAULT_PROFILE, at(5)).scene).toBe('results');
    expect(autoScene(moved, DEFAULT_PROFILE, at(20)).scene).toBe('live');
  });

  it('skips disabled or switched-off steps', () => {
    expect(autoScene(finished, profile({autoResults: false}), at(3)).scene).toBe('nextHeat');
    expect(autoScene(finished, profile({autoNextHeat: false}), at(20)).scene).toBe('live');
    const noResults = resolveProfile({id: 'p', name: 'p', scenes: [{id: 'results', enabled: false}]});
    expect(autoScene(finished, noResults, at(3)).scene).toBe('nextHeat');
    expect(autoScene({...finished, next: undefined}, DEFAULT_PROFILE, at(20)).scene).toBe('live');
  });

  it('ignores an old result after a new start', () => {
    const restarted = {...finished, phase: 'ready' as const, timeline: {...finished.timeline, startedAt: at(30).toISOString()}};
    expect(autoScene(restarted, DEFAULT_PROFILE, at(31)).scene).toBe('live');
  });

  it('shows the break from the live status or after minutes without a start', () => {
    const ready = createDemoModel({phase: 'ready'});
    const p = profile({autoBreak: true, breakAfterMinutes: 10});
    expect(autoScene({...ready, meetingStatus: {type: 'BREAK'}}, p, at(0)).scene).toBe('break');
    expect(autoScene({...ready, meetingStatus: {type: 'BREAK'}}, DEFAULT_PROFILE, at(0)).scene).toBe('live');
    const heatSet = Date.parse(ready.timeline.heatSetAt!);
    expect(autoScene(ready, p, new Date(heatSet + 9 * 60_000)).scene).toBe('live');
    expect(autoScene(ready, p, new Date(heatSet + 11 * 60_000))).toEqual({scene: 'break', mode: 'auto', reason: 'break'});
  });

  it('pins a manual scene until it is removed', () => {
    const override = {scene: 'logo', since: at(0).toISOString()};
    expect(currentScene(finished, DEFAULT_PROFILE, override, at(3))).toEqual({scene: 'logo', mode: 'manual', reason: 'manual'});
    expect(currentScene(finished, DEFAULT_PROFILE, {scene: 'gone', since: ''}, at(3)).scene).toBe('results');
    expect(currentScene(finished, DEFAULT_PROFILE, undefined, at(3)).mode).toBe('auto');
  });

  it('maps keys to scenes', () => {
    expect(sceneForKey(DEFAULT_PROFILE, {key: 'F2'})).toBe('results');
    expect(sceneForKey(DEFAULT_PROFILE, {key: 'Escape'})).toBe('auto');
    expect(sceneForKey(DEFAULT_PROFILE, {key: 'F2', ctrlKey: true})).toBeNull();
    expect(sceneForKey(DEFAULT_PROFILE, {key: 'a'})).toBeNull();
    const input = document.createElement('input');
    expect(sceneForKey(DEFAULT_PROFILE, {key: 'F2', target: input})).toBeNull();
    expect(shortcutFor(DEFAULT_PROFILE, 'break')).toBe('F4');
  });

  it('lists enabled scenes with labels', () => {
    const p = resolveProfile({id: 'p', name: 'p', scenes: [{id: 'blank', enabled: false}, {id: 'ceremony', type: 'message', name: 'Siegerehrung'}]});
    const scenes = selectableScenes(p);
    expect(scenes.some(s => s.id === 'blank')).toBeFalse();
    expect(sceneLabel(scenes.find(s => s.id === 'live')!)).toEqual({key: 'DISPLAY.SCENE.LIVE'});
    expect(sceneLabel(scenes.find(s => s.id === 'ceremony')!)).toEqual({text: 'Siegerehrung'});
  });
});
