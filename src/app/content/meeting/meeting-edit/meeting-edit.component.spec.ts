import {ComponentFixture, fakeAsync, flush, TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {ActivatedRoute, convertToParamMap, Router} from '@angular/router';
import {BehaviorSubject, of} from 'rxjs';
import {environment} from '../../../../environments/environment';
import {AuthService} from '../../../core/service/auth.service';
import {MeetingEditComponent, NEW} from './meeting-edit.component';

describe('MeetingEditComponent (create)', () => {
    const url = environment.api_urls.meeting_service;
    const roles = new BehaviorSubject<string[]>(['manager']);
    let http: HttpTestingController;
    let fixture: ComponentFixture<MeetingEditComponent>;
    let component: MeetingEditComponent;
    const refreshToken = jasmine.createSpy('refreshToken').and.resolveTo({});

    const series = [{_id: 's1', name_full: 'Pokale der Landeshauptstadt', name_short: 'Pokale d. LH', organizer_id: 'o1', location: {_id: 'l1'}}];
    const previous = {
        _id: 'm1', meet_id: 'PLHM26', series: {_id: 's1', name_full: 'Pokale der Landeshauptstadt'}, iteration: 21,
        date_start: '2026-12-11T07:00:00Z', date_end: '2026-12-13T17:00:00Z', state: 'OVER', course: 'SCM', location: {_id: 'l2'},
    };

    function setup(query: Record<string, string>) {
        TestBed.configureTestingModule({
            imports: [MeetingEditComponent],
            providers: [
                {provide: AuthService, useValue: {roles, get rolesValue() { return roles.value; }, refreshToken}},
                {provide: ActivatedRoute, useValue: {paramMap: of(convertToParamMap({})), queryParamMap: of(convertToParamMap(query))}},
            ],
        });
        http = TestBed.inject(HttpTestingController);
        fixture = TestBed.createComponent(MeetingEditComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        http.match(url + 'meeting/manage').forEach(r => r.flush([]));
        http.expectOne(url + 'meeting_series').flush(series);
        http.expectOne(url + 'location').flush([{_id: 'l1', name: 'Schwimmhalle'}, {_id: 'l2', city: 'Dresden'}]);
        http.expectOne(url + 'meeting').flush([previous]);
        flush();
        fixture.detectChanges();
    }

    it('prefills the next iteration from ?from=', fakeAsync(() => {
        setup({from: 'm1'});
        expect(component.seriesId).toBe('s1');
        expect(component.copying).toBeTrue();
        expect(component.dateStart).toBe('2027-12-10T07:00:00Z');
        expect(component.dateEnd).toBe('2027-12-12T17:00:00Z');
        expect(component.meetId).toBe('PLHM27');
        expect(component.iteration).toBe(22);
    }));

    it('creates the iteration with meet_id and dates only, then refreshes the token', fakeAsync(() => {
        setup({from: 'm1'});
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        component.save();
        flush();
        const req = http.expectOne(url + 'meeting/iteration/m1');
        expect(req.request.body).toEqual({meet_id: 'PLHM27', date_start: '2027-12-10T07:00:00Z', date_end: '2027-12-12T17:00:00Z', iteration: 22});
        req.flush({...previous, _id: 'm2', meet_id: 'PLHM27', approval: 'PENDING'});
        flush();
        expect(refreshToken).toHaveBeenCalled();
        expect(navigate).toHaveBeenCalledWith(['/meetings', 'm2'], {queryParams: {created: 1}});
        expect(component.message).toBeUndefined();
        http.match(() => true).forEach(r => r.flush([]));
        flush();
    }));

    it('validates before saving', fakeAsync(() => {
        setup({});
        component.save();
        expect(component.message?.key).toBe('MEETING_MANAGEMENT.ERROR.SERIES');

        component.seriesId = NEW;
        component.seriesChanged();
        component.save();
        expect(component.message?.key).toBe('MEETING_MANAGEMENT.ERROR.SERIES_NAMES');

        component.newSeries = {name_full: 'Neues Meeting', name_medium: '', name_short: 'NM'};
        component.newSeriesShortNameChanged();
        component.dateStartChanged('2027-03-06T08:00:00Z');
        expect(component.meetId).toBe('NM27');
        expect(component.dateEnd).toBe('2027-03-06T08:00:00Z');
        component.save();
        expect(component.message?.key).toBe('MEETING_MANAGEMENT.ERROR.COURSE');
        http.verify();
    }));

    it('sends iteration 0 when the field is cleared', fakeAsync(() => {
        setup({from: 'm1'});
        spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        component.iterationChanged(null);
        component.save();
        flush();
        const req = http.expectOne(url + 'meeting/iteration/m1');
        expect(req.request.body.iteration).toBe(0);
        req.flush({...previous, _id: 'm2'});
        flush();
        http.match(() => true).forEach(r => r.flush([]));
        flush();
    }));

    it('keeps a typed meet_id', fakeAsync(() => {
        setup({from: 'm1'});
        component.meetIdChanged('plh 27x');
        expect(component.meetId).toBe('PLH27X');
        component.dateStartChanged('2028-01-01T08:00:00Z');
        expect(component.meetId).toBe('PLH27X');
    }));
});

describe('MeetingEditComponent (edit)', () => {
    const url = environment.api_urls.meeting_service;
    let http: HttpTestingController;
    let component: MeetingEditComponent;

    const stored = {
        _id: 'm1', meet_id: 'BGF26', series: {_id: 's1', name_full: 'Bergfest'}, iteration: 4,
        date_start: '2026-05-01T08:00:00Z', date_end: '2026-05-02T16:00:00Z', state: 'ANNOUNCED', course: 'SCM',
        location: {_id: 'l1'}, organizer_id: 'o1', tags: ['Kurzbahn'], warnings: [],
        data: {website_url: 'https://old.example', has_livetiming: true, sponsors: [{name: 'Bank'}], push_notification_channel: 'chan'},
        layout: {logo_url: 'https://logo.example', color_set: {primary: '#112233'}},
        added_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
    };

    function setup(roles: string[]) {
        TestBed.configureTestingModule({
            imports: [MeetingEditComponent],
            providers: [
                {provide: AuthService, useValue: {roles: new BehaviorSubject(roles), rolesValue: roles}},
                {provide: ActivatedRoute, useValue: {paramMap: of(convertToParamMap({id: 'm1'})), queryParamMap: of(convertToParamMap({}))}},
            ],
        });
        http = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(MeetingEditComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        http.match(url + 'meeting/manage').forEach(r => r.flush([]));
        http.expectOne(url + 'meeting_series').flush([{_id: 's1', name_full: 'Bergfest'}]);
        http.expectOne(url + 'location').flush([{_id: 'l1', name: 'Halle'}]);
        http.expectOne(url + 'meeting').flush([]);
        flush();
        http.expectOne(url + 'meeting/m1').flush(stored);
        flush();
        fixture.detectChanges();
        return fixture;
    }

    it('sends all edited sub-fields', fakeAsync(() => {
        setup(['manager']);
        component.iterationChanged(null);
        component.tagsText = 'Kurzbahn\n Pokal ';
        component.warningsText = 'Halle 2 gesperrt';
        component.unpublished = true;
        component.data.website_url = ' https://new.example ';
        component.data.has_ftp_result_list = true;
        component.data.ftp_result_list_mask = 'results_*.pdf';
        component.addSponsor();
        component.sponsors[1].name = 'Bäcker';
        component.addSponsor(); // empty: dropped
        component.layout.banner_url = 'https://banner.example';
        component.colors['secondary'] = '#445566';

        const body = component.buildUpdate('l1');
        expect(body.iteration).toBe(0);
        expect(body.tags).toEqual(['Kurzbahn', 'Pokal']);
        expect(body.warnings).toEqual(['Halle 2 gesperrt']);
        expect(body.unpublished).toBeTrue();
        expect(body.data.website_url).toBe('https://new.example');
        expect(body.data.has_livetiming).toBeTrue();
        expect(body.data.has_ftp_result_list).toBeTrue();
        expect(body.data.ftp_result_list_mask).toBe('results_*.pdf');
        expect(body.data.push_notification_channel).toBe('chan');
        expect(body.data.sponsors).toEqual([
            {name: 'Bank', image_url: '', website_url: ''},
            {name: 'Bäcker', image_url: '', website_url: ''},
        ]);
        expect(body.layout.logo_url).toBe('https://logo.example');
        expect(body.layout.banner_url).toBe('https://banner.example');
        expect(body.layout.color_set).toEqual({primary: '#112233', secondary: '#445566', contrast: ''});
        expect(body.organizer_id).toBe('o1');
        // the stored copy is untouched until saved
        expect(stored.data.sponsors.length).toBe(1);
    }));

    it('lets admins revoke an approval', fakeAsync(() => {
        const fixture = setup(['admin']);
        const el: HTMLElement = fixture.nativeElement;
        expect(el.textContent).toContain('MEETING_MANAGEMENT.REVOKE');

        component.reviewNote = 'Termin verschoben';
        component.decide('REJECTED');
        flush();
        const req = http.expectOne(url + 'meeting/approval/m1');
        expect(req.request.method).toBe('PUT');
        expect(req.request.body).toEqual({approval: 'REJECTED', note: 'Termin verschoben'});
        req.flush({...stored, approval: 'REJECTED', approval_note: 'Termin verschoben'});
        flush();
        expect(component.meeting?.isRejected()).toBeTrue();
        expect(component.message?.key).toBe('MEETING_MANAGEMENT.REVOKED_MESSAGE');
        http.match(() => true).forEach(r => r.flush([]));
    }));

    it('hides the approval box from managers', fakeAsync(() => {
        const el: HTMLElement = setup(['manager']).nativeElement;
        expect(el.textContent).not.toContain('MEETING_MANAGEMENT.REVIEW_BOX');
    }));
});
