import {DestroyRef, inject, Injectable} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {BehaviorSubject, distinctUntilChanged, map, Observable} from 'rxjs';
import {Meeting, MeetingImpl, MeetingService} from '@swimresults/angular';
import {AuthService} from './auth.service';
import {canManageMeetings} from '../function/token.functions';

/**
 * The meetings the header offers and the meeting pages show. Managers and admins get `meeting/manage` (also meetings
 * under review); everyone else the public list (approved meetings). Reload after creating, editing or deleting.
 */
@Injectable({
    providedIn: 'root'
})
export class MeetingListService {
    private meetingService = inject(MeetingService);
    private authService = inject(AuthService);

    private meetingsSubject = new BehaviorSubject<MeetingImpl[]>([]);
    public meetings = this.meetingsSubject.asObservable();

    private loadedSubject = new BehaviorSubject<boolean>(false);
    /** false until the first list has arrived (or failed). */
    public loaded = this.loadedSubject.asObservable();

    constructor() {
        this.authService.roles.pipe(
            map(roles => canManageMeetings(roles)),
            distinctUntilChanged(),
            takeUntilDestroyed(inject(DestroyRef)),
        ).subscribe(() => this.reload());
    }

    reload(): void {
        const source: Observable<Meeting[]> = canManageMeetings(this.authService.rolesValue)
            ? this.meetingService.getManageableMeetings()
            : this.meetingService.getMeetings();
        source.subscribe({
            next: meetings => {
                this.meetingsSubject.next((meetings ?? []).map(m => new MeetingImpl(m)));
                this.loadedSubject.next(true);
            },
            error: err => {
                console.error('[MeetingListService] loading meetings failed', err);
                this.loadedSubject.next(true);
            }
        });
    }
}
