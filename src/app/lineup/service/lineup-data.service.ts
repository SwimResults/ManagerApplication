import {inject, Injectable} from '@angular/core';
import {catchError, firstValueFrom, forkJoin, map, Observable, of} from 'rxjs';
import {EventService, MeetingEvent, MeetingImpl, Start, StartService} from '@swimresults/angular';
import {LineupRule} from '../model/lineup-rule';
import {RuleData, RuleEvent} from '../functions/lineup-propose.functions';

export function toRuleEvent(event: MeetingEvent): RuleEvent {
  return {
    number: event.number ?? 0,
    distance: event.distance ?? 0,
    relayDistance: event.relay_distance || undefined,
    styleKey: event.style?.name || undefined,
    genderKey: event.gender || undefined,
  };
}

/** Event numbers a rule reads: the target, all source events and the events of source heats. */
export function ruleEventNumbers(rule: LineupRule): number[] {
  const sources = rule.rounds.flatMap(r => [...(r.from.events ?? []), ...(r.from.event !== undefined ? [r.from.event] : [])]);
  return [...new Set([rule.target.event, ...sources])].sort((a, b) => a - b);
}

/** Loads what proposeLineup needs from the API: the rule's events and all their starts (every call reads fresh). */
@Injectable({
  providedIn: 'root'
})
export class LineupDataService {
  private eventService = inject(EventService);
  private startService = inject(StartService);

  load(rule: LineupRule, meeting: MeetingImpl): Promise<RuleData> {
    const numbers = ruleEventNumbers(rule);
    const event = (n: number): Observable<RuleEvent | undefined> => this.eventService.getEventByMeetingAndNumber(rule.meeting, n)
      .pipe(map(e => e ? toRuleEvent(e) : undefined), catchError(() => of(undefined)));
    const starts = (n: number): Observable<Start[]> => this.startService.getStartsByMeetingAndEvent(rule.meeting, n)
      .pipe(map(s => s ?? []), catchError(() => of([])));

    return firstValueFrom(forkJoin(numbers.map(n => forkJoin([event(n), starts(n)]))).pipe(map(results => {
      const data: RuleData = {
        events: {}, starts: {},
        course: meeting.course || undefined,
        date: meeting.date_start || undefined,
        firstLane: meeting.location?.first_lane || 1,
        laneCount: meeting.location?.lanes || 8,
      };
      results.forEach(([e, s], i) => {
        if (e) data.events[numbers[i]] = e;
        data.starts[numbers[i]] = s;
      });
      return data;
    })));
  }
}
