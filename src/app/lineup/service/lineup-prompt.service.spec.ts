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
});
