import {TestBed} from '@angular/core/testing';
import {of, throwError} from 'rxjs';
import {TranslateModule} from '@ngx-translate/core';
import {Start, StartImpl, StartService} from '@swimresults/angular';
import {HeatStyleEditorComponent, lineupWithStyle} from './heat-style-editor.component';

const start = (id: string, lane: number, extra: Partial<Start> = {}) => ({
  _id: id, lane, heat_number: 2, athlete: id.repeat(24).slice(0, 24), athlete_name: `Athlete ${lane}`,
  athlete_year: 2010, athlete_team: '0'.repeat(24), athlete_team_name: 'SV Test', ...extra,
} as Start);

describe('lineupWithStyle', () => {
  it('changes only the given start and keeps everyone else', () => {
    const entries = lineupWithStyle([start('a', 1), start('b', 2, {style: 'MEDLEY'}), start('c', 3)], 'b', 'BACKSTROKE');
    expect(entries.map(e => [e.lane, e.style])).toEqual([[1, undefined], [2, 'BACKSTROKE'], [3, undefined]]);
  });

  it('clears a style and skips empty lanes', () => {
    const entries = lineupWithStyle([start('a', 1, {style: 'MEDLEY'}), {...start('x', 2), emptyLane: true}], 'a', '');
    expect(entries.length).toBe(1);
    expect('style' in entries[0]).toBeFalse();
  });
});

describe('HeatStyleEditorComponent', () => {
  let service: jasmine.SpyObj<StartService>;

  function create() {
    const fixture = TestBed.createComponent(HeatStyleEditorComponent);
    fixture.componentRef.setInput('meeting', 'M26');
    fixture.componentRef.setInput('event', 40);
    fixture.componentRef.setInput('heat', 2);
    fixture.componentRef.setInput('eventStyle', 'FREESTYLE');
    fixture.componentRef.setInput('starts', [new StartImpl(start('a', 1)), new StartImpl(start('b', 2))]);
    fixture.detectChanges();
    return fixture;
  }

  beforeEach(() => {
    service = jasmine.createSpyObj<StartService>('StartService', ['getStartsByMeetingAndEventAndHeat', 'setHeatLineup']);
    TestBed.configureTestingModule({
      imports: [HeatStyleEditorComponent, TranslateModule.forRoot()],
      providers: [{provide: StartService, useValue: service}],
    });
  });

  it('re-reads the heat and sends the complete line-up', () => {
    // someone added lane 3 meanwhile: it must stay in the line-up
    const current = [start('a', 1), start('b', 2), start('c', 3)];
    service.getStartsByMeetingAndEventAndHeat.and.returnValue(of(current));
    service.setHeatLineup.and.returnValue(of([...current]));
    const fixture = create();
    let emitted: Start[] = [];
    fixture.componentInstance.changed.subscribe(s => emitted = s);

    fixture.componentInstance.setStyle(fixture.componentInstance.starts()[1], 'BACKSTROKE');

    expect(service.getStartsByMeetingAndEventAndHeat).toHaveBeenCalledWith('M26', 40, 2);
    const [meeting, event, heat, entries] = service.setHeatLineup.calls.mostRecent().args;
    expect([meeting, event, heat]).toEqual(['M26', 40, 2]);
    expect(entries.map(e => [e.lane, e.style])).toEqual([[1, undefined], [2, 'BACKSTROKE'], [3, undefined]]);
    expect(emitted.length).toBe(3);
    expect(fixture.componentInstance.saving()).toBeNull();
  });

  it('shows the server message on errors', () => {
    service.getStartsByMeetingAndEventAndHeat.and.returnValue(of([start('a', 1)]));
    service.setHeatLineup.and.returnValue(throwError(() => ({message: 'lineup conflict'})));
    const fixture = create();
    fixture.componentInstance.setStyle(fixture.componentInstance.starts()[0], 'MEDLEY');
    fixture.detectChanges();
    expect(fixture.componentInstance.error()).toBe('lineup conflict');
    expect(fixture.nativeElement.querySelector('.notice.error')).toBeTruthy();
  });
});
