// Which scene a display shows: a manual override (pinned by the operator) or the automatic flow
// live → finish → results (N s) → next heat (until the start or M s) → live; optional break.
// Pure, so every window computes the same scene from the shared model, the profile and the clock.

import {DisplayModel} from '../model/display-model';
import {DisplayProfile, SceneConfig, SceneId} from '../model/display-profile';

/** Manual scene pinned for a profile. */
export interface SceneOverride {
  scene: SceneId;
  /** ISO timestamp. */
  since: string;
}

/** Overrides by profile id. Profiles without an entry run automatically. */
export type SceneOverrides = Record<string, SceneOverride>;

export type SceneReason = 'manual' | 'running' | 'results' | 'nextHeat' | 'break' | 'live';

export interface SceneDecision {
  scene: SceneId;
  mode: 'auto' | 'manual';
  reason: SceneReason;
  /** When the automatic flow switches next (ms since epoch), if it is time based. */
  until?: number;
}

function enabled(profile: DisplayProfile, id: SceneId): boolean {
  return profile.scenes.some(s => s.id === id && s.enabled !== false);
}

const ms = (iso: string | undefined) => iso ? Date.parse(iso) : NaN;

/** The automatic scene. Falls back to live whenever a scene is disabled in the profile. */
export function autoScene(model: DisplayModel, profile: DisplayProfile, now: Date): SceneDecision {
  const a = profile.automation;
  const live: SceneDecision = {scene: 'live', mode: 'auto', reason: 'live'};
  if (model.phase === 'running') return {...live, reason: 'running'};

  const t = model.timeline ?? {};
  const finishedAt = ms(t.finishedAt);
  const startedAt = ms(t.startedAt);
  const nowMs = now.getTime();

  // after a finish, until the next start
  if (model.result && !isNaN(finishedAt) && !(startedAt > finishedAt)) {
    const elapsed = nowMs - finishedAt;
    const resultsMs = Math.max(0, a.resultsSeconds) * 1000;
    if (a.autoResults && elapsed < resultsMs && enabled(profile, 'results')) {
      return {scene: 'results', mode: 'auto', reason: 'results', until: finishedAt + resultsMs};
    }
    // once the timing system shows the next heat, the live scene is its start list
    const sameHeat = model.result.event === model.event?.number && model.result.heat === model.heat.number;
    if (a.autoNextHeat && sameHeat && model.next && enabled(profile, 'nextHeat')) {
      if (a.nextHeatUntil === 'start') return {scene: 'nextHeat', mode: 'auto', reason: 'nextHeat'};
      const end = finishedAt + resultsMs + a.nextHeatUntil * 1000;
      if (nowMs < end) return {scene: 'nextHeat', mode: 'auto', reason: 'nextHeat', until: end};
    }
  }

  if (a.autoBreak && enabled(profile, 'break')) {
    if (model.meetingStatus?.type === 'BREAK') return {scene: 'break', mode: 'auto', reason: 'break'};
    const last = Math.max(...[t.startedAt, t.finishedAt, t.heatSetAt].map(ms).filter(v => !isNaN(v)));
    if (Number.isFinite(last) && nowMs - last > a.breakAfterMinutes * 60_000) {
      return {scene: 'break', mode: 'auto', reason: 'break'};
    }
  }
  return live;
}

/** Override if set (and the scene exists in the profile), else the automatic scene. */
export function currentScene(model: DisplayModel, profile: DisplayProfile, override: SceneOverride | undefined,
                             now: Date): SceneDecision {
  if (override && enabled(profile, override.scene)) return {scene: override.scene, mode: 'manual', reason: 'manual'};
  return autoScene(model, profile, now);
}

/** Enabled scenes in profile order (built-in first, then custom ones). */
export function selectableScenes(profile: DisplayProfile): SceneConfig[] {
  return profile.scenes.filter(s => s.enabled !== false);
}

/** i18n key for built-in scenes, else the custom scene's name. */
export function sceneLabel(scene: SceneConfig): {key?: string; text?: string} {
  const builtIn: Record<string, string> = {
    live: 'DISPLAY.SCENE.LIVE', results: 'DISPLAY.SCENE.RESULTS', nextHeat: 'DISPLAY.SCENE.NEXT_HEAT',
    startList: 'DISPLAY.SCENE.START_LIST', break: 'DISPLAY.SCENE.BREAK', message: 'DISPLAY.SCENE.MESSAGE',
    logo: 'DISPLAY.SCENE.LOGO', blank: 'DISPLAY.SCENE.BLANK',
  };
  if (builtIn[scene.id] && !scene.name) return {key: builtIn[scene.id]};
  return {text: scene.name || scene.title || scene.id};
}

/** Key of a scene in the profile's shortcuts ("F1"), if any. */
export function shortcutFor(profile: DisplayProfile, sceneId: SceneId): string | undefined {
  return Object.entries(profile.shortcuts ?? {}).find(([, id]) => id === sceneId)?.[0];
}

export interface KeyInput {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  /** Element with focus; typing in form fields is never a shortcut. */
  target?: EventTarget | null;
}

/**
 * Scene for a key press: a scene id from the profile's shortcuts, 'auto' for Escape, or null.
 * Ignores keys with Ctrl/Cmd/Alt and keys typed into inputs.
 */
export function sceneForKey(profile: DisplayProfile, event: KeyInput): SceneId | 'auto' | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const target = event.target as HTMLElement | null;
  if (target && typeof target.closest === 'function' && target.closest('input, textarea, select, [contenteditable="true"]')) return null;
  if (event.key === 'Escape') return 'auto';
  const scene = profile.shortcuts?.[event.key];
  return scene && enabled(profile, scene) ? scene : null;
}
