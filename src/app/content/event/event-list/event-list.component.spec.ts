import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MeetingImpl} from '@swimresults/angular';

import {EventListComponent} from './event-list.component';

describe('EventListComponent', () => {
    let component: EventListComponent;
    let fixture: ComponentFixture<EventListComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [EventListComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(EventListComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('meeting', {meet_id: 'TEST'} as MeetingImpl);
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
