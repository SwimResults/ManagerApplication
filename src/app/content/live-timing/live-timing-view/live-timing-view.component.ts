import {Component, inject, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {AlgeTimePipe} from "../../../core/pipe/alge-time.pipe";
import {TranslatePipe} from "@ngx-translate/core";
import {Competitor, CurrentHeatModel} from '../../../core/model/current-heat.model';
import {
    getAvailableMeters,
    getClassForConnectionState,
    getClassForState, getLiveTableRows, LiveTableRow
} from '../../../core/function/live-timing.functions';
import {State} from '../../../core/model/state.model';
import {combineLatest, Subscription} from 'rxjs';
import {AlgeService} from '../../../core/service/alge.service';
import {DisplayDataService} from '../../../display/service/display-data.service';

@Component({
  selector: 'sr-live-timing-view',
    imports: [
        AlgeTimePipe,
        TranslatePipe
    ],
  templateUrl: './live-timing-view.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './live-timing-view.component.scss'
})
export class LiveTimingViewComponent implements OnDestroy {
    private algeService = inject(AlgeService);
    private displayData = inject(DisplayDataService);

    currentHeat: CurrentHeatModel = {} as CurrentHeatModel;
    state: State = State.NOT_RUNNING;
    /** Names from the timing system, else from the SwimResults start list of the heat (OMEGA sends no names). */
    rows: LiveTableRow[] = [];

    currentHeatSubscription: Subscription;
    stateSubscription: Subscription;

    constructor() {
        this.currentHeatSubscription = combineLatest([this.algeService.currentHeat, this.displayData.currentStarts]).subscribe(([heat, list]) => {
            this.currentHeat = heat;
            const starts = list.event === heat.event && list.heat === heat.heat ? list.starts : [];
            this.rows = getLiveTableRows(heat, starts);
        })

        this.stateSubscription = this.algeService.state.subscribe(state => {
            this.state = state;
        })
    }

    ngOnDestroy() {
        this.currentHeatSubscription.unsubscribe();
        this.stateSubscription.unsubscribe();
    }

    protected readonly getClassForState = getClassForState;
    protected readonly getAvailableMeters = getAvailableMeters;
}
