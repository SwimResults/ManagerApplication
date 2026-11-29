import {AfterViewChecked, ChangeDetectionStrategy, Component, ElementRef, inject, Input, OnChanges} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {DisplayLane} from '../model/display-model';
import {ColumnConfig, DisplayProfile} from '../model/display-profile';
import {cellText, DisplayLayout, laneColor} from '../functions/display-render.functions';

interface Row {
  lane: DisplayLane;
  classes: string;
  cells: {id: string; cls: string; text: string; color?: string}[];
}

/**
 * The lane table of the table scenes (live, results, next heat, start list), split into two tables side by side
 * on very wide screens. Animates reordering (FLIP) and lanes that just finished, unless motion is reduced.
 */
@Component({
  selector: 'sr-display-table',
  imports: [TranslatePipe],
  templateUrl: './display-table.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DisplayTableComponent implements OnChanges, AfterViewChecked {
  @Input({required: true}) rows: DisplayLane[] = [];
  @Input({required: true}) columns: ColumnConfig[] = [];
  @Input({required: true}) profile!: DisplayProfile;
  @Input({required: true}) layout!: DisplayLayout;
  @Input() live = false;
  @Input() firstLane = 1;
  /** Scene + event + heat: animations only run while it stays the same. */
  @Input() animationKey = '';

  private host = inject(ElementRef<HTMLElement>);

  tables: Row[][] = [];
  private changed = false;
  private positions = new Map<number, number>();
  private finished = new Set<number>();
  private lastKey = '';

  ngOnChanges() {
    const rows = this.rows.map(lane => this.toRow(lane));
    const perTable = this.layout.tableColumns > 1 ? this.layout.rowsPerTable : rows.length;
    this.tables = [];
    for (let i = 0; i < rows.length; i += Math.max(1, perTable)) this.tables.push(rows.slice(i, i + perTable));
    if (this.tables.length === 0) this.tables.push([]);
    this.changed = true;
  }

  ngAfterViewChecked() {
    if (!this.changed) return;
    this.changed = false;
    this.animate();
  }

  private toRow(lane: DisplayLane): Row {
    const classes: string[] = [];
    if (lane.empty && this.profile.table.emptyLanes === 'dim') classes.push('srd-dim');
    if (lane.status === 'dq') classes.push('srd-dq');
    if (lane.finished && !lane.status) classes.push('srd-finished');
    if (!this.live && this.profile.results.podium && lane.rank && lane.rank <= 3 && !lane.empty) classes.push(`srd-p${lane.rank}`);
    const color = laneColor(lane.lane, this.profile, this.firstLane);
    return {
      lane,
      classes: classes.join(' '),
      cells: this.columns.map(column => ({
        id: column.id,
        cls: `srd-cell srd-col-${column.id} srd-align-${column.align}${column.id === 'lane' && color ? ' srd-lane-color' : ''}`,
        text: cellText(lane, column.id, this.profile),
        color: column.id === 'lane' ? color : undefined,
      })),
    };
  }

  /** FLIP: rows that moved slide from their old position; lanes that just finished flash once. */
  private animate() {
    const element = this.host.nativeElement as HTMLElement;
    const rows = Array.from(element.querySelectorAll<HTMLElement>('.srd-row[data-lane]'));
    const sameView = this.animationKey === this.lastKey;
    const motion = !this.profile.canvas.reducedMotion && !this.profile.canvas.pixel?.enabled
      && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const positions = new Map<number, number>();
    const finished = new Set<number>();

    for (const row of rows) {
      const lane = Number(row.dataset['lane']);
      const top = row.getBoundingClientRect().top;
      positions.set(lane, top);
      if (row.classList.contains('srd-finished')) finished.add(lane);
      if (!sameView || !motion || typeof row.animate !== 'function') continue;

      const previous = this.positions.get(lane);
      if (this.profile.table.reorderAnimation && previous !== undefined && Math.abs(previous - top) > 1) {
        row.animate([{transform: `translateY(${previous - top}px)`}, {transform: 'none'}],
          {duration: 700, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)'});
      }
      if (this.profile.table.finishFlash && this.live && finished.has(lane) && !this.finished.has(lane)) {
        row.animate([{filter: 'brightness(2.2)'}, {filter: 'none'}], {duration: 1200, easing: 'ease-out'});
      }
    }
    this.positions = positions;
    this.finished = finished;
    this.lastKey = this.animationKey;
  }
}
