import {Component, DestroyRef, inject, OnInit, ChangeDetectionStrategy} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {UpperCasePipe} from '@angular/common';
import {RouterLink} from '@angular/router';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {firstValueFrom} from 'rxjs';
import {MeetingImpl, MeetingService} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../layout/group-box/group-box.component';
import {MeetingEditComponent} from '../meeting-edit/meeting-edit.component';
import {AuthService} from '../../../core/service/auth.service';
import {MeetingListService} from '../../../core/service/meeting-list.service';
import {canManageMeetings} from '../../../core/function/token.functions';
import {CreateStep, CREATE_STEPS, previousMeetingOptions} from './meeting-create.functions';

/**
 * Guided creation of a meeting for managers: what happens, new or continued meeting, the form, what's next.
 * Steps are a list (`CREATE_STEPS`) so later steps (conditions, payment) slot in without touching the form.
 */
@Component({
    selector: 'sr-meeting-create',
    imports: [FormsModule, UpperCasePipe, RouterLink, MatIcon, TranslatePipe, GroupBoxComponent, MeetingEditComponent],
    templateUrl: './meeting-create.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './meeting-create.component.scss'
})
export class MeetingCreateComponent implements OnInit {
    private meetingService = inject(MeetingService);
    private meetingListService = inject(MeetingListService);
    private authService = inject(AuthService);
    private destroyRef = inject(DestroyRef);

    readonly steps = CREATE_STEPS;
    step: CreateStep = CREATE_STEPS[0];

    roles: string[] = [];
    /** null until answered */
    continued: boolean | null = null;
    sourceId = '';
    managed: MeetingImpl[] = [];
    others: MeetingImpl[] = [];
    created?: MeetingImpl;

    get canManage(): boolean {
        return canManageMeetings(this.roles);
    }

    get stepIndex(): number {
        return this.steps.indexOf(this.step);
    }

    /** The current step's answers are complete. */
    get canContinue(): boolean {
        switch (this.step) {
            case 'kind':
                return this.continued === false || (this.continued === true && !!this.sourceId);
            default:
                return true;
        }
    }

    ngOnInit() {
        this.authService.roles.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(roles => this.roles = roles);
        this.loadSources();
    }

    /** The user's meetings follow the shared list (it may still be loading); the public ones are fetched once. */
    private async loadSources() {
        const publicMeetings = await firstValueFrom(this.meetingService.getMeetings()).catch(() => []);
        const others = (publicMeetings ?? []).map(m => new MeetingImpl(m));
        this.meetingListService.meetings.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(managed => {
            const options = previousMeetingOptions(managed, others);
            this.managed = options.managed;
            this.others = options.others;
        });
    }

    choose(continued: boolean) {
        this.continued = continued;
        if (continued && !this.sourceId) this.sourceId = this.managed[0]?._id ?? '';
    }

    next() {
        if (!this.canContinue) return;
        this.go(this.steps[this.stepIndex + 1]);
    }

    back() {
        this.go(this.steps[this.stepIndex - 1]);
    }

    private go(step: CreateStep | undefined) {
        if (step) this.step = step;
    }

    onCreated(meeting: MeetingImpl) {
        this.created = meeting;
        this.step = 'done';
    }

    restart() {
        this.created = undefined;
        this.continued = null;
        this.sourceId = '';
        this.step = this.steps[0];
    }
}
