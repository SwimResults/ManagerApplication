import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {MeetingImpl} from '@swimresults/angular';

import {IncidentEditDialogComponent, IncidentEditDialogData} from './incident-edit-dialog.component';

describe('IncidentEditDialogComponent', () => {
    let component: IncidentEditDialogComponent;
    let fixture: ComponentFixture<IncidentEditDialogComponent>;

    beforeEach(async () => {
        const data: IncidentEditDialogData = {
            meeting: {meet_id: 'TEST', date_start: '2026-03-28T08:00:00Z'} as MeetingImpl
        } as IncidentEditDialogData;

        await TestBed.configureTestingModule({
            imports: [IncidentEditDialogComponent],
            providers: [
                {provide: MatDialogRef, useValue: {close: () => undefined}},
                {provide: MAT_DIALOG_DATA, useValue: data}
            ]
        }).compileComponents();

        fixture = TestBed.createComponent(IncidentEditDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create a new incident for the meeting', () => {
        expect(component).toBeTruthy();
        expect(component.incident.meeting).toBe('TEST');
    });
});
