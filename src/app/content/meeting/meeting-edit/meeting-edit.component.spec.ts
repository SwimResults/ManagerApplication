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
    }));

    it('creates the iteration with meet_id and dates only, then refreshes the token', fakeAsync(() => {
        setup({from: 'm1'});
        const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
        component.save();
        flush();
        const req = http.expectOne(url + 'meeting/iteration/m1');
        expect(req.request.body).toEqual({meet_id: 'PLHM27', date_start: '2027-12-10T07:00:00Z', date_end: '2027-12-12T17:00:00Z'});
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

    it('keeps a typed meet_id', fakeAsync(() => {
        setup({from: 'm1'});
        component.meetIdChanged('plh 27x');
        expect(component.meetId).toBe('PLH27X');
        component.dateStartChanged('2028-01-01T08:00:00Z');
        expect(component.meetId).toBe('PLH27X');
    }));
});
