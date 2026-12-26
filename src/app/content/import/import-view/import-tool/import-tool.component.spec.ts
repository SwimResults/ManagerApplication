import {ComponentFixture, TestBed} from '@angular/core/testing';

import {ImportToolComponent} from './import-tool.component';
import {HttpTestingController, provideHttpClientTesting, TestRequest} from "@angular/common/http/testing";
import {MatRadioModule} from "@angular/material/radio";
import {MatIconModule} from "@angular/material/icon";
import {ReactiveFormsModule} from "@angular/forms";
import {provideHttpClient, withInterceptorsFromDi, withXhr} from '@angular/common/http';
import {ImportFileService, MeetingImpl} from '@swimresults/angular';
import {of} from 'rxjs';
import {importPreview, previewEvent} from '../import-report/import-preview.testing';

describe('ImportToolComponent', () => {
  let component: ImportToolComponent;
  let fixture: ComponentFixture<ImportToolComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
        imports: [
        MatRadioModule,
        MatIconModule,
        ReactiveFormsModule, ImportToolComponent],
    providers: [provideHttpClient(withXhr(), withInterceptorsFromDi()), provideHttpClientTesting()]
})
    .compileComponents();

    fixture = TestBed.createComponent(ImportToolComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('with a checked file', () => {
    const file = new File(['x'], 'results.lef');
    let http: HttpTestingController;
    let importFile: jasmine.Spy;

    beforeEach(() => {
      http = TestBed.inject(HttpTestingController);
      const service = TestBed.inject(ImportFileService);
      spyOn(service, 'openStream').and.resolveTo();
      importFile = spyOn(service, 'importFile').and.returnValue(of(undefined) as never);
      component.meeting = {meet_id: 'T26'} as MeetingImpl;
      component.selectedFile = file;
      component.importFileType = 'lef';
      component.importInclude = '1,2';
    });

    async function check(answer: (request: TestRequest) => void) {
      const done = component.onCheck();
      await new Promise(resolve => setTimeout(resolve));
      const request = http.expectOne(r => r.url.endsWith('file/preview'));
      expect((request.request.body as FormData).getAll('include_events')).toEqual(['1', '2']);
      expect((request.request.body as FormData).get('file')).toEqual(file);
      answer(request);
      await done;
    }

    it('imports nothing before the user confirms, then the same file', async () => {
      await check(request => request.flush(importPreview([])));
      expect(importFile).not.toHaveBeenCalled();
      expect(component.report).toBeDefined();

      component.clearFile();
      component.importInclude = '9';
      component.onImportChecked([2]);
      await fixture.whenStable();
      expect(importFile.calls.mostRecent().args[0].include_events).toEqual([2]);
      expect(importFile.calls.mostRecent().args[1]).toBe(file);
      expect(component.report).toBeUndefined();
    });

    it('works for a meeting without events', async () => {
      await check(request => {
        http.expectOne(r => r.url.includes('event/meet/T26')).flush(null);
        request.flush(importPreview([previewEvent(1, {new: true}), previewEvent(2, {new: true})]));
      });
      fixture.detectChanges();
      expect(component.events).toEqual([]);
      expect(fixture.nativeElement.querySelectorAll('sr-import-report .event-name').length).toBe(2);
    });

    it('explains if the file can not be checked', async () => {
      await check(request => request.flush({}, {status: 422, statusText: ''}));
      expect(component.report).toBeUndefined();
      expect(component.reportError).toBe('IMPORT.REPORT.ERROR.FILE');
      expect(component.checking).toBeFalse();
    });

    it('imports directly as before', async () => {
      await component.onImport();
      expect(importFile.calls.mostRecent().args[0].include_events).toEqual([1, 2]);
      expect(component.runningImport).toBeFalse();
    });
  });
});
