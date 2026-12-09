import {exampleRule, LineupRule} from '../model/lineup-rule';
import {promptsAfterFinish} from './lineup-prompt.service';

describe('promptsAfterFinish', () => {
  const rule: LineupRule = {id: 'r', name: 'Battle', ...exampleRule('M26', 40, [3])};

  it('offers the round built from the finished heat', () => {
    expect(promptsAfterFinish([rule], 'M26', 40, 1).map(p => p.heat)).toEqual([2]);
    expect(promptsAfterFinish([rule], 'M26', 40, 2).map(p => p.heat)).toEqual([3]);
  });

  it('offers nothing for the last heat, other events or meetings', () => {
    expect(promptsAfterFinish([rule], 'M26', 40, 3)).toEqual([]);
    expect(promptsAfterFinish([rule], 'M26', 41, 1)).toEqual([]);
    expect(promptsAfterFinish([rule], 'OTHER', 40, 1)).toEqual([]);
  });

  it('offers the target event\'s heat after a source heat of another event', () => {
    const final: LineupRule = {id: 'f', name: 'Finale', meeting: 'M26', target: {event: 50},
      rounds: [{heat: 1, from: {event: 20, heat: 3}, score: 'time', take: 8, lanes: 'seeded', style: 'event'}]};
    expect(promptsAfterFinish([rule, final], 'M26', 20, 3))
      .toEqual([{finishedEvent: 20, finishedHeat: 3, event: 50, heat: 1, rule: final}]);
    expect(promptsAfterFinish([final], 'M26', 50, 3)).toEqual([]);
  });
});
