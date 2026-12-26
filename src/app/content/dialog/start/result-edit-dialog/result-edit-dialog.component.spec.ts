import {ComponentFixture, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {Start} from '@swimresults/angular';
import {ResultEditDialogComponent} from './result-edit-dialog.component';
import {correctionErrorKey, formatResultTime, moveTargets, parseResultTime} from './result-edit.functions';

const SECOND = 1_000_000_000;

function start(id: string, heat: number, lane: number, seconds = 0): Start {
    const results = [{result_type: 'registration', time: 70 * SECOND, added_at: '2026-01-01T09:00:00Z'}];
    if (seconds) results.push({result_type: 'result_list', time: seconds * SECOND, added_at: '2026-01-01T10:00:00Z'});
    return {_id: id, meeting: 'T26', event: 1, heat_number: heat, lane, athlete_name: 'Name ' + id, athlete_team_name: 'SV', results} as unknown as Start;
}

describe('result edit functions', () => {
    it('reads and writes times', () => {
        expect(parseResultTime('1:02,34')).toBe(62.34 * SECOND);
        expect(parseResultTime(' 59.9 ')).toBe(59.9 * SECOND);
        for (const wrong of ['', '10234', '1:02', '1:75,00', 'abc', '0,00']) expect(parseResultTime(wrong)).withContext(wrong).toBeNull();
        expect(formatResultTime(62.349 * SECOND)).toBe('1:02,34');
        expect(formatResultTime(0)).toBe('');
    });

    it('offers the other starts by heat and lane', () => {
        const from = start('a', 2, 1, 60);
        const targets = moveTargets([start('c', 2, 3), from, start('b', 1, 4, 61)], from);
        expect(targets.map(t => t.id)).toEqual(['b', 'c']);
        expect(targets.map(t => t.hasResult)).toEqual([true, false]);
        expect(targets[0].time).toBe('1:01,00');
    });

    it('explains errors', () => {
        expect([0, 401, 403, 404, 409, 500].map(correctionErrorKey))
            .toEqual(['OFFLINE', 'LOGIN', 'PERMISSION', 'NOT_FOUND', 'CHANGED', 'FAILED']);
    });
});

describe('ResultEditDialogComponent', () => {
    let component: ResultEditDialogComponent;
    let fixture: ComponentFixture<ResultEditDialogComponent>;
    let http: HttpTestingController;
    let close: jasmine.Spy;
    const answer = {starts: [], places: 'recalculated'};

    beforeEach(() => {
        close = jasmine.createSpy('close');
        TestBed.configureTestingModule({
            imports: [ResultEditDialogComponent],
            providers: [
                {provide: MatDialogRef, useValue: {close}},
                {provide: MAT_DIALOG_DATA, useValue: {start: start('a', 1, 1, 60), starts: [start('a', 1, 1, 60), start('b', 1, 2, 61), start('c', 1, 3)]}}
            ]
        });
        fixture = TestBed.createComponent(ResultEditDialogComponent);
        component = fixture.componentInstance;
        http = TestBed.inject(HttpTestingController);
        fixture.detectChanges();
    });

    afterEach(() => http.verify());

    it('saves a changed time only', () => {
        const save: HTMLButtonElement = fixture.nativeElement.querySelector('button.primary');
        expect(save.disabled).toBeTrue();
        component.saveTime();

        component.timeInput.set('58,12');
        fixture.detectChanges();
        expect(save.disabled).toBeFalse();
        save.click();
        const request = http.expectOne(r => r.url.endsWith('start/meet/T26/start/a/result') && r.method === 'PUT');
        expect(request.request.body).toEqual({time: 58.12 * SECOND});
        request.flush(answer);
        expect(close).toHaveBeenCalledWith(answer);
    });

    it('asks before removing the time', () => {
        component.removeTime();
        expect(component.confirmRemove()).toBeTrue();
        component.removeTime();
        http.expectOne(r => r.url.endsWith('/start/a/result') && r.method === 'DELETE').flush(answer);
        expect(close).toHaveBeenCalled();
    });

    it('moves to a free start and swaps with a timed one', () => {
        for (const [id, swap] of [['c', false], ['b', true]] as const) {
            component.saving.set(false);
            component.targetId.set(id);
            component.move();
            const request = http.expectOne(r => r.url.endsWith('/start/a/result/move'));
            expect(request.request.body).toEqual({to: id, swap});
            request.flush(answer);
        }
    });

    it('stays open and explains a refused change', () => {
        component.targetId.set('c');
        component.move();
        http.expectOne(r => r.url.endsWith('/move')).flush({message: ''}, {status: 409, statusText: 'Conflict'});
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('RESULT_EDIT.ERROR.CHANGED');
        expect(component.saving()).toBeFalse();
    });
});
