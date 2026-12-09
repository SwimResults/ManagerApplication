import {TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {BehaviorSubject} from 'rxjs';
import {environment} from '../../../environments/environment';
import {AuthService} from './auth.service';
import {MeetingListService} from './meeting-list.service';

describe('MeetingListService', () => {
    const roles = new BehaviorSubject<string[]>([]);
    let http: HttpTestingController;
    const url = environment.api_urls.meeting_service;

    beforeEach(() => {
        roles.next([]);
        TestBed.configureTestingModule({
            providers: [{provide: AuthService, useValue: {roles, get rolesValue() { return roles.value; }}}]
        });
        http = TestBed.inject(HttpTestingController);
    });

    afterEach(() => http.verify());

    it('loads the public list without the manager role, the manageable list with it', () => {
        const service = TestBed.inject(MeetingListService);
        http.expectOne(url + 'meeting').flush([{_id: 'a', meet_id: 'BGF26'}]);

        let ids: string[] = [];
        service.meetings.subscribe(meetings => ids = meetings.map(m => m.meet_id));
        expect(ids).toEqual(['BGF26']);

        roles.next(['manager', 'private']);
        http.expectOne(url + 'meeting/manage').flush([{_id: 'a', meet_id: 'BGF26'}, {_id: 'b', meet_id: 'NEW26', approval: 'PENDING'}]);
        expect(ids).toEqual(['BGF26', 'NEW26']);

        roles.next(['manager']); // same permission: no reload
        http.expectNone(url + 'meeting/manage');
    });
});
