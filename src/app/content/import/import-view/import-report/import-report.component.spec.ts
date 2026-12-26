import {ComponentFixture, TestBed} from '@angular/core/testing';
import {ImportPreview} from '../../../../core/service/import-preview.service';
import {ImportReportComponent} from './import-report.component';
import {importPreview, previewEvent, previewStart} from './import-preview.testing';
import {heatTimes, previewErrorKey, sortStarts, totals} from './import-report.functions';

describe('import report functions', () => {
    it('adds up the events', () => {
        const preview = importPreview([
            previewEvent(1, {new: true, starts: [previewStart('a', {new: true}), previewStart('b', {new: true})]}),
            previewEvent(2, {starts: [previewStart('c')], heats: [{number: 1, old: '', new: ''}], other_persons: 1})
        ]);
        expect(totals(preview)).toEqual({newEvents: 1, newStarts: 2, changedStarts: 1, movedHeats: 1, otherPersons: 1});
    });

    it('puts starts for somebody else first', () => {
        const starts = [previewStart('new', {new: true}), previewStart('changed'), previewStart('other', {other_person: true})];
        expect(sortStarts(starts).map(s => s.name)).toEqual(['other', 'changed', 'new']);
    });

    it('shows the clock time of heats, with the day only if it changes', () => {
        const at = (day: number, hour: number) => new Date(2026, 0, day, hour, 5).toISOString();
        expect(heatTimes(at(1, 9), at(1, 10))).toEqual({old: '09:05', new: '10:05'});
        expect(heatTimes(at(1, 9), at(2, 9))).toEqual({old: '01.01. 09:05', new: '02.01. 09:05'});
        expect(heatTimes('', '0000-01-01T09:30:00Z')).toEqual({old: '–', new: '09:30'});
    });

    it('explains errors', () => {
        expect(previewErrorKey(404)).toContain('NOT_SUPPORTED');
        expect(previewErrorKey(409)).toContain('RUNNING');
        expect(previewErrorKey(0)).toContain('OTHER');
    });
});

describe('ImportReportComponent', () => {
    let fixture: ComponentFixture<ImportReportComponent>;
    let element: HTMLElement;
    let imported: jasmine.Spy;

    function show(preview: ImportPreview) {
        fixture = TestBed.createComponent(ImportReportComponent);
        fixture.componentRef.setInput('preview', preview);
        imported = jasmine.createSpy('importEvents');
        fixture.componentInstance.importEvents.subscribe(imported);
        fixture.detectChanges();
        element = fixture.nativeElement;
    }

    const importButton = () => element.querySelector<HTMLButtonElement>('.footer button')!;
    const checkbox = (index: number) => element.querySelectorAll<HTMLInputElement>('mat-checkbox input')[index];

    beforeEach(() => TestBed.configureTestingModule({imports: [ImportReportComponent]}));

    it('imports everything or the chosen events', () => {
        show(importPreview([previewEvent(1, {new: true}), previewEvent(2), previewEvent(3, {starts: [previewStart('a')]})]));
        expect(element.querySelectorAll('.event-row:not(.head)').length).withContext('event 2 has no changes').toBe(2);
        importButton().click();
        expect(imported).toHaveBeenCalledWith(null);

        checkbox(1).click();
        fixture.detectChanges();
        importButton().click();
        expect(imported).toHaveBeenCalledWith([3]);

        checkbox(2).click();
        fixture.detectChanges();
        expect(importButton().disabled).toBeTrue();
    });

    it('shows old and new values of an opened event', () => {
        show(importPreview([previewEvent(1, {starts: [previewStart('Max', {changes: [{field: 'time', old: '1:00,00', new: '0:59,00'}]})]})]));
        expect(element.querySelector('.details')).toBeNull();
        element.querySelector<HTMLButtonElement>('.event-button')!.click();
        fixture.detectChanges();
        expect(element.querySelector('.change')!.textContent!.replace(/\s/g, '')).toContain('1:00,00→0:59,00');
    });

    it('has nothing to import without changes', () => {
        show(importPreview([previewEvent(1, {not_in_file: [previewStart('Max')]})]));
        expect(importButton().disabled).toBeTrue();
        expect(element.textContent).toContain('IMPORT.REPORT.NO_CHANGES');
        expect(checkbox(0).disabled).toBeTrue();
    });
});
