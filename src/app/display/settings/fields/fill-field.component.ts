import {ChangeDetectionStrategy, Component, computed, input, output} from '@angular/core';
import {TranslatePipe} from '@ngx-translate/core';
import {Fill} from '../../model/display-profile';
import {ColorFieldComponent} from './color-field.component';

type FillKind = 'color' | 'gradient' | 'image';

/** Background: colour, CSS gradient, or image (path/URL, fit, darkening). */
@Component({
  selector: 'sr-fill-field',
  imports: [TranslatePipe, ColorFieldComponent],
  template: `
    <span class="fill-field">
      <select [value]="kind()" (change)="setKind($any($event.target).value)" [attr.aria-label]="label()">
        <option value="color">{{ 'DISPLAY.SETTINGS.FILL.COLOR' | translate }}</option>
        <option value="gradient">{{ 'DISPLAY.SETTINGS.FILL.GRADIENT' | translate }}</option>
        <option value="image">{{ 'DISPLAY.SETTINGS.FILL.IMAGE' | translate }}</option>
      </select>
      @switch (kind()) {
        @case ('color') {
          <sr-color-field [value]="$any(value())" [label]="label()" (valueChange)="valueChange.emit($event)"/>
        }
        @case ('gradient') {
          <input type="text" class="mono" [value]="$any(value()).gradient" placeholder="linear-gradient(180deg, #111 0%, #000 100%)"
                 (change)="valueChange.emit({gradient: $any($event.target).value})" [attr.aria-label]="label()">
        }
        @case ('image') {
          <input type="text" [value]="$any(value()).image" [placeholder]="'DISPLAY.SETTINGS.FILL.IMAGE_HINT' | translate"
                 (change)="patchImage({image: $any($event.target).value.trim()})" [attr.aria-label]="label()">
          <span class="row">
            <select [value]="$any(value()).fit" (change)="patchImage({fit: $any($event.target).value})">
              <option value="cover">{{ 'DISPLAY.SETTINGS.FILL.COVER' | translate }}</option>
              <option value="contain">{{ 'DISPLAY.SETTINGS.FILL.CONTAIN' | translate }}</option>
            </select>
            <label>{{ 'DISPLAY.SETTINGS.FILL.DIM' | translate }}
              <input type="number" min="0" max="1" step="0.05" [value]="$any(value()).dim"
                     (change)="patchImage({dim: +$any($event.target).value})">
            </label>
          </span>
        }
      }
    </span>`,
  styles: `
    .fill-field { display: flex; flex-direction: column; gap: var(--space-1); }
    .row { display: flex; gap: var(--space-2); align-items: center; }
    .row label { display: flex; gap: var(--space-1); align-items: center; white-space: nowrap; }
    .row input { width: 70px; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FillFieldComponent {
  value = input<Fill | undefined>();
  label = input('');
  valueChange = output<Fill>();

  kind = computed<FillKind>(() => {
    const value = this.value();
    if (value && typeof value === 'object') return 'gradient' in value ? 'gradient' : 'image';
    return 'color';
  });

  setKind(kind: FillKind) {
    if (kind === this.kind()) return;
    if (kind === 'color') this.valueChange.emit('#000000');
    else if (kind === 'gradient') this.valueChange.emit({gradient: 'linear-gradient(180deg, #1a1a1a 0%, #000000 100%)'});
    else this.valueChange.emit({image: '', fit: 'cover', dim: 0.3});
  }

  patchImage(patch: Partial<{image: string; fit: 'cover' | 'contain'; dim: number}>) {
    const current = this.value() as {image: string; fit: 'cover' | 'contain'; dim: number};
    this.valueChange.emit({...current, ...patch});
  }
}
