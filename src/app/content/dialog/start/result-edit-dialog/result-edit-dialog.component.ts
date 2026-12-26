import {ChangeDetectionStrategy, Component, computed, inject, signal} from '@angular/core';
import {HttpErrorResponse} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {MAT_DIALOG_DATA, MatDialogActions, MatDialogContent, MatDialogRef, MatDialogTitle} from '@angular/material/dialog';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';
import {Observable} from 'rxjs';
import {Start, StartImpl} from '@swimresults/angular';
import {ResultCorrection, ResultCorrectionService} from '../../../../core/service/result-correction.service';
import {correctionErrorKey, formatResultTime, hasMeasuredResult, moveTargets, parseResultTime} from './result-edit.functions';

export interface ResultEditDialogData {
    start: Start;
    /** All starts of the event: where the result can be moved to. */
    starts: Start[];
}

/** Corrects a stored result: another time, no time, or another swimmer. Closes with the ResultCorrection. */
@Component({
    selector: 'sr-result-edit-dialog',
    imports: [FormsModule, MatDialogActions, MatDialogContent, MatDialogTitle, MatIcon, TranslatePipe],
    templateUrl: './result-edit-dialog.component.html',
    styleUrl: './result-edit-dialog.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush
})
export class ResultEditDialogComponent {
    dialogRef = inject<MatDialogRef<ResultEditDialogComponent, ResultCorrection>>(MatDialogRef);
    private data = inject<ResultEditDialogData>(MAT_DIALOG_DATA);
    private corrections = inject(ResultCorrectionService);

    readonly start = new StartImpl(this.data.start);
    readonly currentTime = formatResultTime(this.start.getResultMilliseconds());
    readonly canMove = hasMeasuredResult(this.data.start);
    readonly targets = moveTargets(this.data.starts, this.data.start);
    readonly heats = [...new Set(this.targets.map(target => target.heat))]
        .map(heat => ({heat, targets: this.targets.filter(target => target.heat === heat)}));

    readonly timeInput = signal(this.currentTime);
    readonly time = computed(() => parseResultTime(this.timeInput()));
    readonly timeText = computed(() => formatResultTime(this.time() ?? 0));
    readonly targetId = signal('');
    readonly target = computed(() => this.targets.find(target => target.id === this.targetId()));

    readonly confirmRemove = signal(false);
    readonly saving = signal(false);
    readonly error = signal('');

    saveTime() {
        const time = this.time();
        if (time === null || this.timeText() === this.currentTime) return;
        this.run(this.corrections.setTime(this.data.start, time));
    }

    removeTime() {
        if (!this.confirmRemove()) {
            this.confirmRemove.set(true);
            return;
        }
        this.run(this.corrections.removeTime(this.data.start));
    }

    move() {
        const target = this.target();
        if (target) this.run(this.corrections.move(this.data.start, target.id, target.hasResult));
    }

    private run(request: Observable<ResultCorrection>) {
        if (this.saving()) return;
        this.saving.set(true);
        this.error.set('');
        request.subscribe({
            next: correction => this.dialogRef.close(correction),
            error: (err: HttpErrorResponse) => {
                this.saving.set(false);
                this.error.set('RESULT_EDIT.ERROR.' + correctionErrorKey(err.status));
            }
        });
    }
}
