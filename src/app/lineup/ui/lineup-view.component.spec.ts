import {TestBed} from '@angular/core/testing';
import {provideRouter} from '@angular/router';
import {TranslateModule} from '@ngx-translate/core';
import {of} from 'rxjs';
import {EventService, MeetingEvent, MeetingImpl, Start, StartService} from '@swimresults/angular';
import {CurrentMeetingService} from '../../core/service/current-meeting.service';
import {LineupDataService} from '../service/lineup-data.service';
import {LineupViewComponent, startsByHeat} from './lineup-view.component';

const start = (heat: number, lane: number) => ({_id: `${heat}.${lane}`, heat_number: heat, lane} as Start);

describe('startsByHeat', () => {
  it('groups by heat, skips heat 0 and sorts heats and lanes', () => {
    const heats = startsByHeat([start(2, 3), start(1, 5), start(0, 1), start(2, 1), start(1, 4)]);
    expect([...heats.keys()]).toEqual([1, 2]);
    expect(heats.get(1)!.map(s => s.lane)).toEqual([4, 5]);
    expect(heats.get(2)!.map(s => s.lane)).toEqual([1, 3]);
  });
});

describe('LineupViewComponent', () => {
  async function create(url: string) {
    TestBed.configureTestingModule({
      imports: [LineupViewComponent, TranslateModule.forRoot()],
      providers: [
        provideRouter([{path: 'lineup', component: LineupViewComponent}, {path: 'lineup/:event_number', component: LineupViewComponent}]),
        {provide: CurrentMeetingService, useValue: {currentMeeting: of({meet_id: 'M26'} as MeetingImpl)}},
        {provide: EventService, useValue: {getEventsByMeeting: () => of([{_id: 'b', number: 7}, {_id: 'a', number: 3}] as MeetingEvent[])}},
        {provide: StartService, useValue: {getStartsByMeetingAndEvent: () => of([start(1, 2), start(1, 1)])}},
        {provide: LineupDataService, useValue: {load: () => new Promise(() => {})}},
      ],
    });
    const {RouterTestingHarness} = await import('@angular/router/testing');
    const harness = await RouterTestingHarness.create();
    const view = await harness.navigateByUrl(url, LineupViewComponent);
    harness.detectChanges();
    return {harness, view};
  }

  it('asks for an event when none is selected', async () => {
    const {harness, view} = await create('/lineup');
    expect(view.eventNumber).toBe(0);
    expect(view.events.map(e => e.number)).toEqual([3, 7]);
    expect(harness.routeNativeElement!.querySelector('sr-lineup-panel')).toBeNull();
  });

  it('shows the rules and the heats of the selected event', async () => {
    const {harness, view} = await create('/lineup/7?prepare=2');
    expect(view.eventNumber).toBe(7);
    expect(view.prepareHeat).toBe(2);
    expect(view.heats.get(1)!.map(s => s.lane)).toEqual([1, 2]);
    expect(harness.routeNativeElement!.querySelector('sr-lineup-panel')).not.toBeNull();
    expect(harness.routeNativeElement!.querySelectorAll('sr-heat-style-editor').length).toBe(1);
  });
});
