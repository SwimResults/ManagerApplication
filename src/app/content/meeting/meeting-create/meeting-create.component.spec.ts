import {ComponentFixture, fakeAsync, flush, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {provideRouter} from '@angular/router';
import {BehaviorSubject} from 'rxjs';
import {MeetingImpl} from '@swimresults/angular';
import {environment} from '../../../../environments/environment';
import {AuthService} from '../../../core/service/auth.service';
import {MeetingCreateComponent} from './meeting-create.component';

describe('MeetingCreateComponent', () => {
    const url = environment.api_urls.meeting_service;
    let fixture: ComponentFixture<MeetingCreateComponent>;
    let component: MeetingCreateComponent;
    let http: HttpTestingController;

    function setup(roles: string[]) {
        TestBed.configureTestingModule({
            imports: [MeetingCreateComponent],
            providers: [provideRouter([]), {provide: AuthService, useValue: {roles: new BehaviorSubject(roles), rolesValue: roles}}],
        });
        http = TestBed.inject(HttpTestingController);
        fixture = TestBed.createComponent(MeetingCreateComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        // the shared list (manage for managers, the public list otherwise) and the wizard's public list
        http.match(url + 'meeting/manage').forEach(r => r.flush([{_id: 'own', meet_id: 'OWN26', date_start: '2026-01-01'}]));
        http.match(url + 'meeting').forEach(r => r.flush([{_id: 'pub', meet_id: 'PUB26', date_start: '2026-02-01'}]));
        flush();
        fixture.detectChanges();
    }

    it('only lets managers start', fakeAsync(() => {
        setup([]);
        expect(fixture.nativeElement.textContent).toContain('MEETING_MANAGEMENT.MANAGERS_ONLY');
    }));

    it('needs an answer, and a source for a continued meeting, before the form', fakeAsync(() => {
        setup(['manager']);
        component.next();
        expect(component.step).toBe('kind');
        expect(component.canContinue).toBeFalse();

        component.choose(true);
        expect(component.sourceId).toBe('own');
        expect(component.others.map(m => m._id)).toEqual(['pub']);
        component.next();
        expect(component.step).toBe('details');

        component.back();
        component.choose(false);
        component.next();
        expect(component.step).toBe('details');
        http.match(() => true).forEach(r => r.flush([]));
        flush();
    }));

    it('shows the summary after creation and can start over', fakeAsync(() => {
        setup(['manager']);
        component.onCreated(new MeetingImpl({_id: 'n', meet_id: 'NEW27'} as never));
        fixture.detectChanges();
        expect(component.step).toBe('done');
        expect(fixture.nativeElement.textContent).toContain('MEETING_CREATE.DONE.NEXT_STEPS');
        component.restart();
        expect(component.step).toBe('intro');
        expect(component.continued).toBeNull();
    }));
});
