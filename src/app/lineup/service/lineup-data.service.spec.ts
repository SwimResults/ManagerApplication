import {TestBed} from '@angular/core/testing';
import {of, throwError} from 'rxjs';
import {EventService, MeetingEvent, MeetingImpl, Start, StartService} from '@swimresults/angular';
import {exampleRule, LineupRule} from '../model/lineup-rule';
import {LineupDataService, ruleEventNumbers, toRuleEvent} from './lineup-data.service';

const RULE: LineupRule = {id: 'r', name: 'r', ...exampleRule('M26', 40, [12, 3, 3])};

describe('LineupDataService', () => {
  it('lists the target and source events once', () => {
    expect(ruleEventNumbers(RULE)).toEqual([3, 12, 40]);
    const fromHeat = {...RULE, rounds: [...RULE.rounds, {...RULE.rounds[1], heat: 4, from: {event: 20, heat: 1}}]};
    expect(ruleEventNumbers(fromHeat)).toEqual([3, 12, 20, 40]);
  });

  it('converts API events', () => {
    expect(toRuleEvent({number: 3, distance: 100, gender: 'FEMALE', style: {name: 'BACKSTROKE'}} as MeetingEvent))
      .toEqual({number: 3, distance: 100, relayDistance: undefined, styleKey: 'BACKSTROKE', genderKey: 'FEMALE'});
  });

  it('loads events, starts and the meeting\'s pool; missing data stays empty', async () => {
    const events = jasmine.createSpyObj<EventService>('EventService', ['getEventByMeetingAndNumber']);
    const starts = jasmine.createSpyObj<StartService>('StartService', ['getStartsByMeetingAndEvent']);
    events.getEventByMeetingAndNumber.and.callFake((_m: string, n: number) =>
      n === 12 ? throwError(() => ({message: 'not found'})) : of({number: n, distance: 100, gender: 'FEMALE'} as MeetingEvent));
    starts.getStartsByMeetingAndEvent.and.callFake((_m: string, n: number) => of(n === 3 ? [{_id: 's'} as Start] : []));
    TestBed.configureTestingModule({providers: [
      {provide: EventService, useValue: events}, {provide: StartService, useValue: starts},
    ]});

    const meeting = {meet_id: 'M26', course: 'SCM', date_start: '2026-12-05', location: {first_lane: 0, lanes: 10}} as unknown as MeetingImpl;
    const data = await TestBed.inject(LineupDataService).load(RULE, meeting);
    expect(Object.keys(data.events)).toEqual(['3', '40']);
    expect(data.starts[3].length).toBe(1);
    expect(data.starts[12]).toEqual([]);
    expect([data.course, data.date, data.firstLane, data.laneCount]).toEqual(['SCM', '2026-12-05', 1, 10]);
  });
});
