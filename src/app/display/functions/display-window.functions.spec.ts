import {assignmentFor, assignmentsToRestore, defaultScreenId, DisplayScreen, OpenDisplayWindow, upsertAssignment} from './display-window.functions';

const screen = (id: number, primary = false): DisplayScreen =>
  ({id, index: id, label: `S${id}`, bounds: {x: 0, y: 0, width: 1920, height: 1080}, scaleFactor: 1, primary});
const win = (screenId: number, profileId = 'p'): OpenDisplayWindow =>
  ({windowId: screenId * 10, profileId, screenId, fullscreen: true, pixel: false, title: ''});

describe('display window functions', () => {
  it('suggests a free secondary screen', () => {
    const screens = [screen(1, true), screen(2), screen(3)];
    expect(defaultScreenId(screens, [])).toBe(2);
    expect(defaultScreenId(screens, [win(2)])).toBe(3);
    expect(defaultScreenId(screens, [win(2), win(3)])).toBe(2);
    expect(defaultScreenId([screen(1, true)], [])).toBe(1);
    expect(defaultScreenId([], [])).toBeUndefined();
  });

  it('remembers one assignment per screen', () => {
    let assignments = upsertAssignment([], {screenId: 2, profileId: 'a', fullscreen: true});
    assignments = upsertAssignment(assignments, {screenId: 3, profileId: 'b'});
    assignments = upsertAssignment(assignments, {screenId: 2, profileId: 'c', fullscreen: false});
    expect(assignments.length).toBe(2);
    expect(assignmentFor(assignments, 2)).toEqual({screenId: 2, profileId: 'c', fullscreen: false});
    expect(assignmentFor(assignments, undefined)).toBeUndefined();
  });

  it('restores only connected screens without a window and with an existing profile', () => {
    const assignments = [
      {screenId: 2, profileId: 'a'}, {screenId: 3, profileId: 'b'}, {screenId: 4, profileId: 'c'}, {screenId: 5, profileId: 'gone'},
    ];
    const result = assignmentsToRestore(assignments, [screen(1, true), screen(2), screen(3), screen(5)], [win(3)], id => id !== 'gone');
    expect(result.map(a => a.screenId)).toEqual([2]);
  });
});
