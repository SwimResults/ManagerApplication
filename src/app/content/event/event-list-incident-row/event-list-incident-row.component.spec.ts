import {ComponentFixture, TestBed} from '@angular/core/testing';
import {Incident, IncidentImpl} from '@swimresults/angular';

import {EventListIncidentRowComponent} from './event-list-incident-row.component';

describe('EventListIncidentRowComponent', () => {
    let component: EventListIncidentRowComponent;
    let fixture: ComponentFixture<EventListIncidentRowComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [EventListIncidentRowComponent]
        }).compileComponents();

        fixture = TestBed.createComponent(EventListIncidentRowComponent);
        component = fixture.componentInstance;
        fixture.componentRef.setInput('incident', new IncidentImpl({
            _id: 'i1', type: 'TIMELESS', name: 'break', start: '2026-03-28T12:00:00Z', end: '2026-03-28T12:30:00Z'
        } as Incident));
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
