import {ChangeDetectionStrategy, Component, computed, input, output} from '@angular/core';
import {MatIcon} from '@angular/material/icon';
import {TranslatePipe} from '@ngx-translate/core';

/** Ordered list of items (header/footer slots): move left/right, remove, add from the options. */
@Component({
  selector: 'sr-item-list',
  imports: [MatIcon, TranslatePipe],
  template: `
    <span class="item-list">
      @for (item of items(); track $index; let i = $index; let last = $last) {
        <span class="chip">
          {{ labelPrefix() + item | translate }}
          <button class="ghost icon-only" [disabled]="i === 0" (click)="move(i, -1)" [title]="'DISPLAY.SETTINGS.MOVE_UP' | translate"><mat-icon>chevron_left</mat-icon></button>
          <button class="ghost icon-only" [disabled]="last" (click)="move(i, 1)" [title]="'DISPLAY.SETTINGS.MOVE_DOWN' | translate"><mat-icon>chevron_right</mat-icon></button>
          <button class="ghost icon-only" (click)="remove(i)" [title]="'DISPLAY.SETTINGS.REMOVE' | translate"><mat-icon>close</mat-icon></button>
        </span>
      }
      @if (available().length) {
        <select class="add" (change)="add($any($event.target)); " [attr.aria-label]="'DISPLAY.SETTINGS.ADD' | translate">
          <option value="" selected>+ {{ 'DISPLAY.SETTINGS.ADD' | translate }}</option>
          @for (option of available(); track option) {
            <option [value]="option">{{ labelPrefix() + option | translate }}</option>
          }
        </select>
      }
    </span>`,
  styles: `
    .item-list { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; }
    .chip { display: inline-flex; align-items: center; gap: 2px; padding: 0 2px 0 8px; border: 1px solid var(--border);
      border-radius: var(--radius); background: var(--surface-alt); font-size: var(--font-size-sm); }
    .chip button { min-height: 20px; width: 20px; padding: 0; }
    .chip mat-icon { font-size: 16px; width: 16px; height: 16px; }
    select.add { width: auto; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemListComponent {
  items = input<readonly string[]>([]);
  options = input<readonly string[]>([]);
  /** i18n prefix for item labels, e.g. "DISPLAY.SETTINGS.HEADER_ITEM.". */
  labelPrefix = input('');
  /** Allow the same item twice. */
  repeat = input(false);
  itemsChange = output<string[]>();

  available = computed(() => this.repeat() ? this.options() : this.options().filter(o => !this.items().includes(o)));

  move(index: number, delta: number) {
    const items = [...this.items()];
    const [item] = items.splice(index, 1);
    items.splice(index + delta, 0, item);
    this.itemsChange.emit(items);
  }

  remove(index: number) {
    this.itemsChange.emit(this.items().filter((_item, i) => i !== index));
  }

  add(select: HTMLSelectElement) {
    const value = select.value;
    select.value = '';
    if (value) this.itemsChange.emit([...this.items(), value]);
  }
}
