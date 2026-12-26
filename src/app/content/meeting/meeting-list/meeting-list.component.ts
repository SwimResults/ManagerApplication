import {Component, DestroyRef, inject, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {MatIcon} from '@angular/material/icon';
import {MatTooltip} from '@angular/material/tooltip';
import {TranslatePipe} from '@ngx-translate/core';
import {MeetingApproval, MeetingImpl, MeetingService} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {MeetingListService} from '../../../core/service/meeting-list.service';
import {AuthService} from '../../../core/service/auth.service';
import {SnackBarService} from '../../../core/service/ui/snack-bar.service';
import {HasRoleDirective} from '../../../core/directive/has-role.directive';
import {canManageMeetings} from '../../../core/function/token.functions';

/** Meetings the user manages (admins: all), with their review state; admins approve or reject pending ones. */
@Component({
    selector: 'sr-meeting-list',
    imports: [FormsModule, RouterLink, MatIcon, MatTooltip, TranslatePipe, GroupBoxComponent, HasRoleDirective],
    templateUrl: './meeting-list.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './meeting-list.component.scss'
})
export class MeetingListComponent implements OnInit {
    private meetingListService = inject(MeetingListService);
    private meetingService = inject(MeetingService);
    private authService = inject(AuthService);
    private snackBar = inject(SnackBarService);
    private destroyRef = inject(DestroyRef);

    meetings: MeetingImpl[] = [];
    pending: MeetingImpl[] = [];
    loaded = false;
    roles: string[] = [];

    /** id of the meeting whose delete button waits for the second click */
    confirmDeleteId?: string;
    /** admin notes per meeting id */
    notes: Record<string, string> = {};
    busyId?: string;

    ngOnInit() {
        this.meetingListService.meetings.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(meetings => {
            this.meetings = meetings;
            this.pending = meetings.filter(m => m.isPending());
        });
        this.meetingListService.loaded.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(loaded => this.loaded = loaded);
        this.authService.roles.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(roles => this.roles = roles);
        this.reload();
    }

    reload() {
        this.meetingListService.reload();
    }

    get canManage(): boolean {
        return canManageMeetings(this.roles);
    }

    get isAdmin(): boolean {
        return this.roles.includes('admin');
    }

    approvalBadge(meeting: MeetingImpl): string {
        if (meeting.isPending()) return 'warning';
        if (meeting.isRejected()) return 'danger';
        return 'success';
    }

    approvalKey(meeting: MeetingImpl): string {
        return 'MEETING_MANAGEMENT.APPROVAL.' + (meeting.approval ?? 'APPROVED');
    }

    /** Managers may delete their meetings only while they are under review; admins always. */
    canDelete(meeting: MeetingImpl): boolean {
        return this.isAdmin || !meeting.isApproved();
    }

    delete(meeting: MeetingImpl) {
        if (this.confirmDeleteId !== meeting._id) {
            this.confirmDeleteId = meeting._id;
            return;
        }
        this.confirmDeleteId = undefined;
        this.busyId = meeting._id;
        this.meetingService.deleteMeeting(meeting._id).subscribe({
            next: () => {
                this.busyId = undefined;
                this.snackBar.openAndTranslate('MEETING_MANAGEMENT.DELETED');
                this.meetingListService.reload();
            },
            error: err => this.failed(err, 'MEETING_MANAGEMENT.DELETE_FAILED')
        });
    }

    decide(meeting: MeetingImpl, approval: Exclude<MeetingApproval, 'PENDING'>) {
        this.busyId = meeting._id;
        const note = (this.notes[meeting._id] ?? '').trim();
        this.meetingService.setApproval(meeting._id, note ? {approval, note} : {approval}).subscribe({
            next: () => {
                this.busyId = undefined;
                this.snackBar.openAndTranslate(approval === 'APPROVED' ? 'MEETING_MANAGEMENT.APPROVED_MESSAGE' : 'MEETING_MANAGEMENT.REJECTED_MESSAGE');
                this.meetingListService.reload();
            },
            error: err => this.failed(err, 'MEETING_MANAGEMENT.SAVE_FAILED')
        });
    }

    private failed(err: unknown, key: string) {
        this.busyId = undefined;
        console.error(err);
        this.snackBar.openAndTranslate(key);
    }
}
