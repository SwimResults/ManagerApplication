import {ChangeDetectionStrategy, Component, computed, input, linkedSignal, output, signal} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {MatCheckbox} from '@angular/material/checkbox';
import {TranslatePipe} from '@ngx-translate/core';
import {MeetingEvent} from '@swimresults/angular';
import {GroupBoxComponent} from '../../../../layout/group-box/group-box.component';
import {ImportPreview} from '../../../../core/service/import-preview.service';
import {EventSummary, heatTimes, sortStarts, summarize, totals} from './import-report.functions';

/** Shows what an import would change and lets the user choose the events. */
@Component({
    selector: 'sr-import-report',
    templateUrl: './import-report.component.html',
    styleUrl: './import-report.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [MatIcon, MatCheckbox, TranslatePipe, GroupBoxComponent]
})
export class ImportReportComponent {
    readonly preview = input.required<ImportPreview>();
    /** The meeting's events, for their names. */
    readonly events = input<MeetingEvent[]>([]);
    readonly fileName = input('');
    readonly running = input(false);

    /** Event numbers to import, or null for the whole file. */
    readonly importEvents = output<number[] | null>();
    readonly closed = output<void>();

    protected readonly summaries = computed(() => this.preview().events.map(summarize));
    /** Only events with something to see; the others are counted. */
    protected readonly shown = computed(() => this.summaries().filter(s => s.changes || s.event.not_in_file.length > 0));
    protected readonly sameEvents = computed(() => this.summaries().length - this.shown().length);
    protected readonly changed = computed(() => this.summaries().filter(s => s.changes).map(s => s.event.number));
    protected readonly totals = computed(() => totals(this.preview()));

    protected readonly chosen = linkedSignal(() => new Set(this.changed()));
    protected readonly allChosen = computed(() => this.chosen().size === this.changed().length);
    protected readonly open = linkedSignal<ImportPreview, number | null>({source: this.preview, computation: () => null});
    protected readonly listOpen = signal(false);

    protected readonly sortStarts = sortStarts;
    protected readonly heatTimes = heatTimes;

    protected eventOf(number: number): MeetingEvent | undefined {
        return this.events().find(e => e.number === number);
    }

    protected toggle(number: number): void {
        this.chosen.update(chosen => {
            const next = new Set(chosen);
            if (!next.delete(number)) next.add(number);
            return next;
        });
    }

    protected toggleAll(): void {
        this.chosen.set(this.allChosen() ? new Set() : new Set(this.changed()));
    }

    protected toggleOpen(summary: EventSummary): void {
        this.open.update(open => open === summary.event.number ? null : summary.event.number);
    }

    protected start(): void {
        this.importEvents.emit(this.allChosen() ? null : [...this.chosen()].sort((a, b) => a - b));
    }
}
