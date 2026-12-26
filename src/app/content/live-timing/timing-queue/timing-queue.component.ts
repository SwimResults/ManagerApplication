import {Component, inject, ChangeDetectionStrategy} from '@angular/core';
import {AsyncPipe, DatePipe} from '@angular/common';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe, TranslateService} from '@ngx-translate/core';
import {ImportService} from '../../../core/service/import.service';
import {TimingQueueService} from '../../../core/service/timing-queue.service';

const SHOWN_FAILED = 5;

/** Starts, times and stops that SwimResults doesn't have yet or didn't accept. Shows nothing if there are none. */
@Component({
    selector: 'sr-timing-queue',
    imports: [AsyncPipe, DatePipe, MatIcon, TranslatePipe],
    templateUrl: './timing-queue.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './timing-queue.component.scss'
})
export class TimingQueueComponent {
    protected queue = inject(TimingQueueService);
    private translate = inject(TranslateService);

    protected status = this.queue.status;
    protected active = inject(ImportService).liveTimingActive;
    protected readonly shownFailed = SHOWN_FAILED;

    removeWaiting() {
        if (this.confirmRemove()) this.queue.removeWaiting();
    }

    removeFailed() {
        if (this.confirmRemove()) this.queue.removeFailed();
    }

    private confirmRemove(): boolean {
        return window.confirm(this.translate.instant('TIMING_QUEUE.REMOVE_CONFIRM'));
    }
}
