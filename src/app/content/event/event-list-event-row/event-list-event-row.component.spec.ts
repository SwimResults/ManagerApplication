import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MeetingEvent} from '@swimresults/angular';

import {EventListEventRowComponent} from './event-list-event-row.component';

describe('EventListEventRowComponent', () => {
    let component: EventListEventRowComponent;
    let fixture: ComponentFixture<EventListEventRowComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [EventListEventRowComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(EventListEventRowComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('event', {
            _id: 'e1', number: 3, distance: 100, gender: 'FEMALE', style: {name: 'FREESTYLE'}
        } as MeetingEvent);
        fixture.detectChanges();
    });

    it('should render the event number', () => {
        expect(component).toBeTruthy();
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('3');
    });
});
