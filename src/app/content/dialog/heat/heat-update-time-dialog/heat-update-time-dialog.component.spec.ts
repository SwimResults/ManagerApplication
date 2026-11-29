import {ComponentFixture, TestBed} from '@angular/core/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {Heat} from '@swimresults/angular';

import {HeatUpdateTimeDialogComponent, HeatUpdateTimeDialogData} from './heat-update-time-dialog.component';

describe('HeatUpdateTimeDialogComponent', () => {
    let component: HeatUpdateTimeDialogComponent;
    let fixture: ComponentFixture<HeatUpdateTimeDialogComponent>;

    beforeEach(async () => {
        const data: HeatUpdateTimeDialogData = {
            heat: {_id: 'h1', event: 1, number: 2, start_delay_estimation: '2026-03-28T09:30:00Z'} as Heat
        };

        await TestBed.configureTestingModule({
            imports: [HeatUpdateTimeDialogComponent],
            providers: [
                {provide: MatDialogRef, useValue: {close: () => undefined}},
                {provide: MAT_DIALOG_DATA, useValue: data}
            ]
        }).compileComponents();

        fixture = TestBed.createComponent(HeatUpdateTimeDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });
});
