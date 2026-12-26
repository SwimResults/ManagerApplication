import {Component, DestroyRef, inject, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ActivatedRoute, Router} from '@angular/router';
import {FormsModule} from '@angular/forms';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {MatIcon} from '@angular/material/icon';
import {EventService, MeetingEvent, MeetingImpl, Start, StartImpl, StartService} from '@swimresults/angular';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {GroupBoxComponent} from '../../layout/group-box/group-box.component';
import {SpinnerComponent} from '../../layout/element/spinner/spinner.component';
import {HeatStyleEditorComponent} from '../../content/event/heat-style-editor/heat-style-editor.component';
import {LineupPanelComponent} from './lineup-panel.component';
import {MeetingSettingsSyncService} from '../../core/settings-sync/meeting-settings-sync.service';
import {SettingsSyncStatusComponent} from '../../core/settings-sync/settings-sync-status.component';
import {SettingsSyncConflictComponent} from '../../core/settings-sync/settings-sync-conflict.component';
import {LINEUP_RULES_KIND} from '../service/lineup-rules.service';

/** Starts of an event by heat (heats > 0, lanes ascending, heats ascending). */
export function startsByHeat(starts: Start[]): Map<number, StartImpl[]> {
  const heats = new Map<number, StartImpl[]>();
  for (const start of starts) {
    if (start.heat_number <= 0) continue;
    if (!heats.has(start.heat_number)) heats.set(start.heat_number, []);
    heats.get(start.heat_number)!.push(new StartImpl(start));
  }
  for (const list of heats.values()) list.sort((a, b) => a.lane - b.lane);
  return new Map([...heats.entries()].sort((a, b) => a[0] - b[0]));
}

/**
 * "Startlisten" page (`#/lineup/<event>`): pick an event, then its start list rules (proposals per heat) and the own
 * style per start. `?prepare=<heat>` (from the prompt after a finished heat) opens that heat's proposal.
 */
@Component({
  selector: 'sr-lineup-view',
  imports: [FormsModule, TranslatePipe, MatIcon, GroupBoxComponent, SpinnerComponent, HeatStyleEditorComponent, LineupPanelComponent,
    SettingsSyncStatusComponent, SettingsSyncConflictComponent],
  templateUrl: './lineup-view.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    .page-actions select { min-width: 22em; }
    .heats { display: flex; flex-direction: column; gap: var(--space-4); }
  `,
})
export class LineupViewComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private eventService = inject(EventService);
  private startService = inject(StartService);
  private currentMeeting = inject(CurrentMeetingService);
  private destroyRef = inject(DestroyRef);
  private translate = inject(TranslateService);
  private settingsSync = inject(MeetingSettingsSyncService);

  readonly rulesKind = LINEUP_RULES_KIND;

  meeting?: MeetingImpl;
  events: MeetingEvent[] = [];
  /** Selected event number (0 = none). */
  eventNumber = 0;
  prepareHeat?: number;
  heats = new Map<number, StartImpl[]>();
  loadingStarts = false;

  ngOnInit() {
    void this.settingsSync.syncNow();
    this.currentMeeting.currentMeeting.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(meeting => {
      const changed = meeting?.meet_id !== this.meeting?.meet_id;
      this.meeting = meeting;
      if (changed) {
        this.fetchEvents();
        this.fetchStarts();
      }
    });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(p => {
      this.eventNumber = Number(p.get('event_number')) || 0;
      this.fetchStarts();
    });
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(q => {
      this.prepareHeat = Number(q.get('prepare')) || undefined;
    });
  }

  selectEvent(number: number) {
    void this.router.navigate(number ? ['/lineup', number] : ['/lineup']);
  }

  get selectedEvent(): MeetingEvent | undefined {
    return this.events.find(e => e.number === this.eventNumber);
  }

  /** "7 – 100m Freistil Damen" (style, extension and gender only when set). */
  eventLabel(event: MeetingEvent): string {
    const distance = event.relay_distance ? event.relay_distance : event.distance;
    const style = event.style?.name ? this.translate.instant(`COMMON.STYLE.${event.style.name}.NAME`) : '';
    const gender = event.gender ? this.translate.instant(`COMMON.GENDER.${event.gender}.NAME`) : '';
    return [`${event.number}`, '–', distance ? `${distance}m` : '', style, event.name_extension ?? '', gender].filter(p => p).join(' ');
  }

  /** API style key of the selected event ('' while loading). */
  get eventStyleKey(): string {
    return this.selectedEvent?.style?.name ?? '';
  }

  fetchEvents() {
    this.events = [];
    if (!this.meeting?.meet_id) return;
    this.eventService.getEventsByMeeting(this.meeting.meet_id).subscribe({
      next: events => this.events = [...(events ?? [])].sort((a, b) => (a.number ?? 0) - (b.number ?? 0)),
      error: () => this.events = [],
    });
  }

  fetchStarts() {
    this.heats = new Map();
    if (!this.meeting?.meet_id || !this.eventNumber) return;
    const event = this.eventNumber;
    this.loadingStarts = true;
    this.startService.getStartsByMeetingAndEvent(this.meeting.meet_id, event).subscribe({
      next: starts => {
        if (event !== this.eventNumber) return;
        this.heats = startsByHeat(starts ?? []);
        this.loadingStarts = false;
      },
      error: () => this.loadingStarts = false,
    });
  }

  /** A heat's starts after a style change. */
  onHeatChanged(heat: number, starts: Start[]) {
    this.heats.set(heat, starts.map(s => new StartImpl(s)).sort((a, b) => a.lane - b.lane));
  }
}
