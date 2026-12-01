import {PointsCourse} from '../../core/points/points-base-times';

// Display-ready data, built in the main window (DisplayDataService) and shared with all display windows.
// Plain JSON (no Maps, no class instances) so it can travel over IPC unchanged.
// All times are ALGE units (1/10000 s); conversion to text happens only in formatting helpers.

/**
 * diffToRegistration: signed, biggest improvement first. closestToRegistration: absolute difference, the lane
 * closest to its registration time wins (target-time races).
 */
export type SortKey = 'finalTime' | 'diffToRegistration' | 'closestToRegistration' | 'points' | 'lane';

/** Which source wins for name, team and year of a lane. */
export type NameSource = 'timingFirst' | 'apiFirst' | 'apiOnly' | 'timingOnly';

export type DisplayPhase = 'idle' | 'ready' | 'running' | 'finished';

export type LaneStatus = 'dq' | 'dns' | 'dnf';

export interface DisplayMeeting {
  id: string;
  name: string;
  logoUrl?: string;
  colors?: {primary?: string; secondary?: string};
  liveUrl?: string;
  /** ISO start date; picks the points base time table. */
  date?: string;
  /** Pool length; no points without it. */
  course?: PointsCourse;
}

export interface DisplayEvent {
  number: number;
  distance: number;
  relayDistance?: string;
  /** Translated style name, or the timing system's text. */
  style: string;
  /** API style key (FREESTYLE, MEDLEY, …); needed for points. */
  styleKey?: string;
  /** Translated gender name. */
  gender?: string;
  /** API gender key (MALE, FEMALE, MIXED); needed for points. */
  genderKey?: string;
  extension?: string;
  isFinal: boolean;
  isPrelim: boolean;
  finalName?: string;
  /** Pre-formatted and translated, e.g. "100m Freistil weiblich Finale". */
  fullName: string;
  source: 'api' | 'timing';
}

export interface DisplayHeatInfo {
  number: number;
  /** Number of heats of the event, if known from the API. */
  count?: number;
  /** ISO date-time of the planned start (API estimation). */
  plannedStart?: string;
}

export interface DisplaySplit {
  meter: number;
  time: number;
}

export interface DisplayLane {
  lane: number;
  /** No athlete and no timing data. */
  empty: boolean;
  /** Full name ("Vorname Nachname"; relays: team). */
  name: string;
  firstName?: string;
  lastName?: string;
  year?: number;
  team?: string;
  registrationTime?: number;
  splits: DisplaySplit[];
  /** Metres of the latest split, 0 before the first one. */
  currentMeter: number;
  lap: number;
  lastSplit?: number;
  /** Time at the race distance; only set when the lane finished. */
  finalTime?: number;
  finished: boolean;
  rank?: number;
  diffToRegistration?: number;
  /**
   * Running time − registration time while the lane swims (negative until the registration time is reached).
   * Not part of the shared model: sceneTable() sets it for the live scene from model.runningTime.
   */
  liveDiffToRegistration?: number;
  diffToLeader?: number;
  /** World Aquatics points of the final time (or from the API, if it sends them); uses the lane's own style. */
  points?: number;
  status?: LaneStatus;
  /** The start's own style key, if it doesn't swim the event's style (API only). */
  styleKey?: string;
  /** Translated name of styleKey ("Rücken"). */
  style?: string;
  source: {name: 'api' | 'timing' | 'none'};
}

export interface DisplayResult {
  event: number;
  heat: number;
  /** Event of the finished heat (the live event may already be the next one). */
  eventInfo?: DisplayEvent;
  heatCount?: number;
  /** ISO timestamp of the finish signal. */
  finishedAt: string;
  sortKey: SortKey;
  /** Sorted and ranked (see sortAndRank). */
  lanes: DisplayLane[];
}

export interface DisplayNextHeat {
  event: DisplayEvent;
  heat: DisplayHeatInfo;
  lanes: DisplayLane[];
}

/** From the SwimResults live status: type BREAK, BEFORE_START, DAY_END, END, HEAT or NONE. */
export interface DisplayMeetingStatus {
  type: string;
  /** Manual message of the organiser, if any. */
  text?: string;
  /** Next start (ISO), for BREAK / BEFORE_START / DAY_END. */
  until?: string;
}

/** When things happened (ISO timestamps); drives the automatic scene flow. */
export interface DisplayTimeline {
  /** Last start signal. */
  startedAt?: string;
  /** Last finish signal. */
  finishedAt?: string;
  /** Last change of the timing system's event/heat numbers. */
  heatSetAt?: string;
}

export interface DisplayModel {
  /** Increments on every published change. */
  version: number;
  meeting?: DisplayMeeting;
  event?: DisplayEvent;
  heat: DisplayHeatInfo;
  phase: DisplayPhase;
  /** -1 = none. */
  runningTime: number;
  /** One per pool lane (firstLane … firstLane+laneCount-1), plus lanes with data outside that range. Lane order. */
  lanes: DisplayLane[];
  laneCount: number;
  firstLane: number;
  /** Snapshot at the last finish signal, kept until the next start. */
  result?: DisplayResult;
  next?: DisplayNextHeat;
  /** Break info from the SwimResults live status (polled while a meeting is selected). */
  meetingStatus?: DisplayMeetingStatus;
  timeline: DisplayTimeline;
}

export function createEmptyDisplayModel(): DisplayModel {
  return {
    version: 0,
    heat: {number: 0},
    phase: 'idle',
    runningTime: -1,
    lanes: [],
    laneCount: 0,
    firstLane: 1,
    timeline: {},
  };
}
