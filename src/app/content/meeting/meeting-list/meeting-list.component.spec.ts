import {TestBed} from '@angular/core/testing';
import {HttpTestingController} from '@angular/common/http/testing';
import {BehaviorSubject} from 'rxjs';
import {environment} from '../../../../environments/environment';
import {AuthService} from '../../../core/service/auth.service';
import {MeetingListComponent} from './meeting-list.component';

describe('MeetingListComponent', () => {
    const roles = new BehaviorSubject<string[]>([]);
    const url = environment.api_urls.meeting_service;
    let http: HttpTestingController;

    const meetings = [
        {_id: 'a', meet_id: 'BGF26', series: {name_full: 'Bergfest'}, date_start: '2026-05-01T08:00:00Z', date_end: '2026-05-02T18:00:00Z', state: 'ANNOUNCED'},
        {_id: 'b', meet_id: 'NEW26', series: {name_full: 'Neu'}, date_start: '2026-06-01T08:00:00Z', date_end: '2026-06-01T18:00:00Z', state: 'ANNOUNCED', approval: 'PENDING'},
    ];

    function render(withRoles: string[]) {
        roles.next(withRoles);
        TestBed.configureTestingModule({
            imports: [MeetingListComponent],
            providers: [{provide: AuthService, useValue: {roles, get rolesValue() { return roles.value; }}}],
        });
        http = TestBed.inject(HttpTestingController);
        const fixture = TestBed.createComponent(MeetingListComponent);
        fixture.detectChanges();
        http.match(url + 'meeting/manage').forEach(req => req.flush(meetings));
        http.match(url + 'meeting').forEach(req => req.flush(meetings.slice(0, 1)));
        fixture.detectChanges();
        return fixture.nativeElement as HTMLElement;
    }

    it('shows the review panel only to admins', () => {
        const el = render(['admin']);
        expect(el.textContent).toContain('MEETING_MANAGEMENT.REVIEW_TITLE');
        expect(el.querySelectorAll('table').length).toBe(2);
    });

    it('lists the manager\'s meetings with their review state, without the review panel', () => {
        const el = render(['manager']);
        expect(el.textContent).not.toContain('MEETING_MANAGEMENT.REVIEW_TITLE');
        expect(el.textContent).toContain('NEW26');
        expect(el.querySelector('.status-badge.warning')?.textContent).toContain('MEETING_MANAGEMENT.APPROVAL.PENDING');
        // managers may delete only meetings under review
        expect(el.querySelectorAll('tbody tr')[0].textContent).toContain('BGF26');
        expect(el.querySelectorAll('tbody tr')[0].querySelectorAll('button').length).toBe(2);
        expect(el.querySelectorAll('tbody tr')[1].querySelectorAll('button').length).toBe(3);
    });

    it('tells other users that meetings are for managers', () => {
        const el = render([]);
        expect(el.textContent).toContain('MEETING_MANAGEMENT.MANAGERS_ONLY');
    });
});
