import {createDemoModel} from './display-demo.functions';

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
});
