import {ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, OnDestroy, signal, untracked, viewChild} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {ElectronService} from '../../core/service/electron.service';
import {DISPLAY_SETTINGS_KIND, DisplayConfigService} from '../service/display-config.service';
import {MeetingSettingsSyncService} from '../../core/settings-sync/meeting-settings-sync.service';
import {SettingsSyncStatusComponent} from '../../core/settings-sync/settings-sync-status.component';
import {SettingsSyncConflictComponent} from '../../core/settings-sync/settings-sync-conflict.component';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {DisplayControlComponent} from '../control/display-control.component';
import {DisplayPreviewComponent} from './display-preview.component';
import {ColorFieldComponent} from './fields/color-field.component';
import {FillFieldComponent} from './fields/fill-field.component';
import {ItemListComponent} from './fields/item-list.component';
import {
  ASPECTS, COLUMN_IDS, ColumnConfig, CUSTOM_SCENE_TYPES, DisplayProfile, FONT_IDS, FOOTER_ITEMS, HEADER_ITEMS,
  NAME_FORMATS, NAME_SOURCES, SceneConfig, SceneType, SORT_KEYS, StoredProfile
} from '../model/display-profile';
import {DEFAULT_PRESET_ID, isPresetId, STANDARD_SCENES} from '../model/display-presets';
import {allProfiles, diffProfile, findProfile, newProfileId, resolveProfile, setIn, uniqueName} from '../functions/display-config.functions';
import {formatDisplayName} from '../functions/display-format.functions';
import {sceneLabel} from '../functions/display-scene.functions';
import {ImportResult} from '../functions/display-config.functions';
import {NameSource} from '../model/display-model';

export type SettingsTab = 'general' | 'headerFooter' | 'table' | 'look' | 'flow' | 'scenes' | 'shortcuts';

interface Message {
  type: 'success' | 'info' | 'warning' | 'danger';
  key: string;
  params?: Record<string, unknown>;
  details?: string[];
}

/** How long to wait after the last change before saving (and updating open displays). */
const SAVE_DELAY_MS = 150;
const HISTORY_SIZE = 20;
const TABLE_SCENES = ['live', 'results', 'nextHeat', 'startList'];
const SAMPLE_NAME = {name: 'Anna Lena Müller', firstName: 'Anna Lena', lastName: 'Müller'};

/**
 * Display settings ("Anzeige"): manage profiles (new, duplicate, delete, default, export/import), edit the selected
 * profile in tabs with a live preview, and control open displays. Edits are saved as a diff against the profile's
 * preset ~150 ms after the last change, so open display windows update live. Presets are read-only.
 */
@Component({
  selector: 'sr-display-settings',
  imports: [FormsModule, MatIcon, TranslatePipe, GroupBoxComponent, DisplayControlComponent, DisplayPreviewComponent,
    SettingsSyncStatusComponent, SettingsSyncConflictComponent,
    ColorFieldComponent, FillFieldComponent, ItemListComponent],
  templateUrl: './display-settings.component.html',
  styleUrl: './display-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplaySettingsComponent implements OnDestroy {
  private configService = inject(DisplayConfigService);
  private translate = inject(TranslateService);
  readonly isElectron = inject(ElectronService).isElectron;

  private fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  config = toSignal(this.configService.config, {initialValue: this.configService.configValue});
  readonly displayKind = DISPLAY_SETTINGS_KIND;
  /** Selected meeting; profiles belong to it. */
  meeting = toSignal(inject(CurrentMeetingService).currentMeeting);
  oldProfilesOffered = toSignal(this.configService.oldProfilesOffered, {initialValue: false});
  /** Opens with the profile last used on this PC for the meeting. */
  private selected = signal<string | null>(this.configService.lastProfileId() ?? null);
  tab = signal<SettingsTab>('general');
  message = signal<Message | null>(null);
  confirmDelete = signal(false);
  history = signal<StoredProfile[]>([]);

  profiles = computed(() => allProfiles(this.config()));
  profileId = computed(() => {
    const id = this.selected();
    if (id && findProfile(this.config(), id)) return id;
    // e.g. another meeting selected: its last used profile, else its default
    return this.configService.lastProfileId() ?? this.config().defaultProfileId;
  });
  stored = computed(() => findProfile(this.config(), this.profileId()) ?? findProfile(this.config(), DEFAULT_PRESET_ID)!);
  isPreset = computed(() => isPresetId(this.stored().id));
  isDefault = computed(() => this.config().defaultProfileId === this.stored().id);
  basePresetName = computed(() => {
    const basedOn = this.stored().basedOn;
    return basedOn ? findProfile(this.config(), basedOn)?.name : undefined;
  });

  /** The profile being edited (complete); saved as a diff. */
  working = signal<DisplayProfile>(resolveProfile(this.stored()));
  private workingId = this.stored().id;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  readonly tabs: SettingsTab[] = ['general', 'headerFooter', 'table', 'look', 'flow', 'scenes', 'shortcuts'];
  readonly aspects = ASPECTS;
  readonly fonts = FONT_IDS;
  readonly headerItems = HEADER_ITEMS;
  readonly footerItems = FOOTER_ITEMS;
  readonly columnIds = COLUMN_IDS;
  readonly nameFormats = NAME_FORMATS.map(f => ({value: f, example: formatDisplayName(SAMPLE_NAME, f)}));
  readonly nameSources = NAME_SOURCES;
  readonly sortKeys = SORT_KEYS;
  readonly customSceneTypes = CUSTOM_SCENE_TYPES;
  readonly tableScenes = TABLE_SCENES;
  readonly keys = Array.from({length: 12}, (_v, i) => `F${i + 1}`);
  readonly standardSceneIds = STANDARD_SCENES.map(s => s.id);

  constructor() {
    void inject(MeetingSettingsSyncService).syncNow();
    // follow the stored profile: on selection change, and on external changes (undo, other window) while not editing
    effect(() => {
      const stored = this.stored();
      untracked(() => {
        const resolved = resolveProfile(stored);
        if (stored.id !== this.workingId) {
          this.workingId = stored.id;
          this.history.set([]);
          this.confirmDelete.set(false);
          this.working.set(resolved);
        } else if (this.saveTimer === null && JSON.stringify(resolved) !== JSON.stringify(this.working())) {
          this.working.set(resolved);
        }
      });
    });
  }

  ngOnDestroy() {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.commit();
    }
  }

  // --- editing ------------------------------------------------------------------------------------------------

  patch(path: (string | number)[], value: unknown) {
    if (this.isPreset()) return;
    this.working.update(p => setIn(p, path, value));
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.commit(), SAVE_DELAY_MS);
  }

  /** Number fields: ignore empty/invalid input instead of storing NaN. */
  patchNumber(path: (string | number)[], value: unknown, min = -Infinity, max = Infinity) {
    const n = typeof value === 'number' ? value : parseFloat(String(value));
    if (!Number.isFinite(n)) return;
    this.patch(path, Math.min(max, Math.max(min, n)));
  }

  private commit() {
    this.saveTimer = null;
    const before = this.stored();
    if (isPresetId(before.id)) return;
    const next = diffProfile(this.working(), before.basedOn);
    if (JSON.stringify(next) === JSON.stringify(before)) return;
    this.history.update(h => [...h, before].slice(-HISTORY_SIZE));
    void this.configService.saveProfile(next);
  }

  undo() {
    const history = this.history();
    const previous = history[history.length - 1];
    if (!previous) return;
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.history.set(history.slice(0, -1));
    this.working.set(resolveProfile(previous));
    void this.configService.saveProfile(previous);
  }

  resetToPreset() {
    const stored = this.stored();
    if (isPresetId(stored.id)) return;
    const reset: StoredProfile = {id: stored.id, name: stored.name, ...(stored.basedOn ? {basedOn: stored.basedOn} : {})};
    this.history.update(h => [...h, stored].slice(-HISTORY_SIZE));
    this.working.set(resolveProfile(reset));
    void this.configService.saveProfile(reset);
  }

  // --- profiles -----------------------------------------------------------------------------------------------

  select(id: string) {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.commit();
    }
    this.selected.set(id);
    this.configService.rememberProfile(id);
    this.message.set(null);
  }

  async newProfile() {
    const name = uniqueName(this.translate.instant('DISPLAY.SETTINGS.NEW_NAME'), this.profiles().map(p => p.name));
    const profile: StoredProfile = {id: newProfileId(), name, basedOn: DEFAULT_PRESET_ID};
    if (await this.configService.saveProfile(profile)) this.select(profile.id);
  }

  async duplicate() {
    const copyName = `${this.stored().name} ${this.translate.instant('DISPLAY.SETTINGS.COPY_SUFFIX')}`;
    const copy = await this.configService.duplicate(this.stored().id, copyName);
    if (copy) {
      this.select(copy.id);
      this.tab.set('general');
    }
  }

  async delete() {
    if (!this.confirmDelete()) {
      this.confirmDelete.set(true);
      return;
    }
    this.confirmDelete.set(false);
    const id = this.stored().id;
    if (await this.configService.deleteProfile(id)) this.selected.set(null);
  }

  setDefault() {
    void this.configService.setDefault(this.stored().id);
  }

  setNameSource(value: NameSource) {
    void this.configService.save({...this.config(), nameSource: value});
  }

  // --- export / import ----------------------------------------------------------------------------------------

  async exportProfile(all: boolean) {
    const result = all
      ? await this.configService.exportProfiles(undefined, 'anzeigen')
      : await this.configService.exportProfiles([this.stored().id], this.stored().name);
    if (result.canceled) return;
    if (result.error) this.message.set({type: 'danger', key: 'DISPLAY.SETTINGS.EXPORT_FAILED', params: {error: result.error}});
    else this.message.set({type: 'success', key: 'DISPLAY.SETTINGS.EXPORTED', params: {file: result.filePath ?? ''}, details: result.warnings});
  }

  async exportOldProfiles() {
    const result = await this.configService.exportOldProfiles();
    if (result.canceled) return;
    if (result.error) this.message.set({type: 'danger', key: 'DISPLAY.SETTINGS.EXPORT_FAILED', params: {error: result.error}});
    else this.message.set({type: 'success', key: 'DISPLAY.SETTINGS.EXPORTED', params: {file: result.filePath ?? ''}, details: result.warnings});
  }

  async importProfiles() {
    if (!this.isElectron) {
      this.fileInput()?.nativeElement.click();
      return;
    }
    this.showImport(await this.configService.importFromFile());
  }

  async importFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = '';
    if (file) this.showImport(await this.configService.importText(await file.text()));
  }

  private showImport(result: ImportResult & {canceled?: boolean}) {
    if (result.canceled) return;
    if (result.error) {
      this.message.set({type: 'danger', key: 'DISPLAY.SETTINGS.IMPORT_FAILED', params: {error: result.error}, details: result.warnings});
      return;
    }
    this.message.set({
      type: result.warnings.length ? 'warning' : 'success', key: 'DISPLAY.SETTINGS.IMPORTED',
      params: {count: result.added.length, names: result.added.map(p => p.name).join(', ')}, details: result.warnings,
    });
    if (result.added[0]) this.select(result.added[0].id);
  }

  // --- columns ------------------------------------------------------------------------------------------------

  moveColumn(index: number, delta: number) {
    const columns = [...this.working().table.columns];
    const [column] = columns.splice(index, 1);
    columns.splice(index + delta, 0, column);
    this.patch(['table', 'columns'], columns);
  }

  removeColumn(index: number) {
    this.patch(['table', 'columns'], this.working().table.columns.filter((_c, i) => i !== index));
  }

  addColumn(select: HTMLSelectElement) {
    const id = select.value as ColumnConfig['id'];
    select.value = '';
    if (!id) return;
    const numeric = !['name', 'team', 'style'].includes(id);
    this.patch(['table', 'columns'], [...this.working().table.columns,
      {id, width: numeric ? 1.5 : 3, align: numeric ? 'right' : 'left', visible: true} as ColumnConfig]);
  }

  /** Scene checkboxes of a column: none checked = all table scenes. */
  columnInScene(column: ColumnConfig, scene: string): boolean {
    return !column.showIn?.length || column.showIn.includes(scene);
  }

  /** At least one scene stays checked (an empty list would mean "all"); hiding a column is the visible checkbox. */
  toggleColumnScene(index: number, scene: string, on: boolean) {
    const column = this.working().table.columns[index];
    let showIn = column.showIn?.length ? [...column.showIn] : [...TABLE_SCENES];
    showIn = on ? [...new Set([...showIn, scene])] : showIn.filter(s => s !== scene);
    if (showIn.length === 0) {
      // re-render so the checkbox shows checked again
      this.working.update(p => ({...p}));
      return;
    }
    const all = TABLE_SCENES.every(s => showIn.includes(s));
    this.patch(['table', 'columns', index, 'showIn'], all ? undefined : showIn);
  }

  // --- scenes and shortcuts -----------------------------------------------------------------------------------

  sceneName(scene: SceneConfig): {key?: string; text?: string} {
    return sceneLabel(scene);
  }

  isCustomScene(scene: SceneConfig): boolean {
    return !this.standardSceneIds.includes(scene.id);
  }

  addScene(select: HTMLSelectElement) {
    const type = select.value as SceneType;
    select.value = '';
    if (!type) return;
    const name = this.translate.instant(`DISPLAY.SETTINGS.NEW_SCENE.${type.toUpperCase()}`);
    const scene: SceneConfig = {id: `custom-${Date.now().toString(36)}`, type, name, enabled: true, title: name,
      align: 'center', showClock: type !== 'message'};
    this.patch(['scenes'], [...this.working().scenes, scene]);
  }

  removeScene(index: number) {
    const scene = this.working().scenes[index];
    const shortcuts = Object.fromEntries(Object.entries(this.working().shortcuts).filter(([, id]) => id !== scene.id));
    this.patch(['shortcuts'], shortcuts);
    this.patch(['scenes'], this.working().scenes.filter((_s, i) => i !== index));
  }

  shortcutOf(sceneId: string): string {
    return Object.entries(this.working().shortcuts).find(([, id]) => id === sceneId)?.[0] ?? '';
  }

  /** One key per scene and one scene per key. */
  setShortcut(sceneId: string, key: string) {
    const shortcuts = Object.fromEntries(Object.entries(this.working().shortcuts)
      .filter(([k, id]) => id !== sceneId && k !== key));
    if (key) shortcuts[key] = sceneId;
    this.patch(['shortcuts'], shortcuts);
  }

  sceneForKey(key: string): string | undefined {
    return this.working().shortcuts[key];
  }

  // --- lane colours -------------------------------------------------------------------------------------------

  setLaneColor(index: number, color: string) {
    const colors = [...(this.working().theme.laneColors ?? [])];
    colors[index] = color;
    this.patch(['theme', 'laneColors'], colors);
  }

  addLaneColor() {
    this.patch(['theme', 'laneColors'], [...(this.working().theme.laneColors ?? []), '#3a86ff']);
  }

  removeLaneColor(index: number) {
    const colors = (this.working().theme.laneColors ?? []).filter((_c, i) => i !== index);
    this.patch(['theme', 'laneColors'], colors.length ? colors : undefined);
  }

  // --- misc ---------------------------------------------------------------------------------------------------

  setPixelEnabled(on: boolean) {
    const pixel = this.working().canvas.pixel ?? {enabled: false, width: 384, height: 192, x: 0, y: 0, integerScale: true};
    this.patch(['canvas', 'pixel'], {...pixel, enabled: on});
  }

  setNextHeatMode(mode: 'start' | 'seconds') {
    this.patch(['automation', 'nextHeatUntil'], mode === 'start' ? 'start' : 30);
  }

  sponsorsText(): string {
    return this.working().footer.sponsors.join('\n');
  }

  setSponsors(text: string) {
    this.patch(['footer', 'sponsors'], text.split('\n').map(s => s.trim()).filter(s => s));
  }
}
