import {createDemoModel, simulateRace} from './display-demo.functions';
import {autoScene} from './display-scene.functions';
import {DEFAULT_PROFILE} from '../model/display-presets';

describe('createDemoModel', () => {
  it('builds a running heat with some lanes finished', () => {
    const model = createDemoModel({lanes: 8, phase: 'running'});
    expect(model.phase).toBe('running');
    expect(model.lanes.length).toBe(8);
    expect(model.lanes.every(l => l.name)).toBeTrue();
    expect(model.lanes.filter(l => l.finished).length).toBe(3);
    expect(model.next!.lanes.length).toBe(8);
    expect(model.result).toBeUndefined();
  });

  it('builds a finished heat with a DQ and an empty lane at 10 lanes', () => {
    const model = createDemoModel({lanes: 10, phase: 'finished', final: true});
    expect(model.phase).toBe('finished');
    expect(model.event!.isFinal).toBeTrue();
    expect(model.lanes[0].empty).toBeTrue();
    const result = model.result!;
    expect(result.lanes[0].rank).toBe(1);
    expect(result.lanes.some(l => l.status === 'dq')).toBeTrue();
    expect(result.lanes[result.lanes.length - 1].empty).toBeTrue();
  });

  it('starts without times when ready', () => {
    const model = createDemoModel({lanes: 4, phase: 'ready', firstLane: 0});
    expect(model.lanes.map(l => l.lane)).toEqual([0, 1, 2, 3]);
    expect(model.lanes.every(l => l.splits.length === 0)).toBeTrue();
  });

  it('simulates a race from ready to results', () => {
    const ready = simulateRace(1000);
    expect(ready.model.phase).toBe('ready');
    expect(autoScene(ready.model, DEFAULT_PROFILE, ready.now).scene).toBe('live');

    const running = simulateRace(2000 + 8000);  // 32 s race time: everyone past 50 m
    expect(running.model.phase).toBe('running');
    expect(running.model.runningTime).toBe(320000);
    expect(running.model.lanes.every(l => l.currentMeter === 50)).toBeTrue();

    const finished = simulateRace(2000 + 17000);
    expect(finished.model.phase).toBe('finished');
    expect(finished.model.result!.lanes[0].rank).toBe(1);
    expect(autoScene(finished.model, DEFAULT_PROFILE, finished.now).scene).toBe('results');
    expect(finished.done).toBeFalse();

    const later = simulateRace(2000 + 16005 + 16000);
    expect(autoScene(later.model, DEFAULT_PROFILE, later.now).scene).toBe('nextHeat');
    expect(simulateRace(2000 + 16005 + 26000).done).toBeTrue();
  });
});
