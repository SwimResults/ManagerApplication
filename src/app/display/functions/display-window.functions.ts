// Display windows and screens: which screen to suggest, remembered assignments (last profile per screen).

import {WindowAssignment} from '../model/display-profile';

/** Router URL of a display window: `/display`, `/display/<profile>`, with query; not `/display-setup`. */
export function isDisplayUrl(url: string): boolean {
  return /^\/display(\/|\?|$)/.test(url);
}

/** True in a display window (main.js loads it with `#/display` in the URL). */
export function isDisplayWindow(): boolean {
  return isDisplayUrl(window.location.hash.replace(/^#/, ''));
}

export interface DisplayScreen {
  id: number;
  /** 1-based, as shown by "identify screens". */
  index: number;
  label: string;
  bounds: {x: number; y: number; width: number; height: number};
  scaleFactor: number;
  primary: boolean;
}

export interface OpenDisplayWindow {
  windowId: number;
  profileId: string | null;
  screenId: number;
  fullscreen: boolean;
  pixel: boolean;
  title: string;
}

/** Suggested screen for a new display: a secondary screen without a display, else any secondary, else the primary. */
export function defaultScreenId(screens: DisplayScreen[], windows: OpenDisplayWindow[]): number | undefined {
  const secondary = screens.filter(s => !s.primary);
  const free = secondary.find(s => !windows.some(w => w.screenId === s.id));
  return (free ?? secondary[0] ?? screens.find(s => s.primary) ?? screens[0])?.id;
}

/** Remembers the last profile/fullscreen per screen (one entry per screen). */
export function upsertAssignment(assignments: WindowAssignment[], assignment: WindowAssignment): WindowAssignment[] {
  const others = assignments.filter(a => a.screenId !== assignment.screenId);
  return [...others, assignment];
}

export function assignmentFor(assignments: WindowAssignment[], screenId: number | undefined): WindowAssignment | undefined {
  return screenId === undefined ? undefined : assignments.find(a => a.screenId === screenId);
}

/** Remembered assignments whose screen is connected and that have no open window on that screen yet. */
export function assignmentsToRestore(assignments: WindowAssignment[], screens: DisplayScreen[],
                                     windows: OpenDisplayWindow[], profileExists: (id: string) => boolean): WindowAssignment[] {
  return assignments.filter(a => a.screenId !== undefined
    && screens.some(s => s.id === a.screenId)
    && !windows.some(w => w.screenId === a.screenId)
    && profileExists(a.profileId));
}
