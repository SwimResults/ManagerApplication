import {ChangeDetectionStrategy, Component, computed, input, output} from '@angular/core';

/** Colour as picker + text (the text also takes rgba(), names or "transparent"). */
@Component({
  selector: 'sr-color-field',
  template: `
    <span class="color-field">
      <input type="color" [value]="hex()" (input)="valueChange.emit($any($event.target).value)" [attr.aria-label]="label()">
      <input type="text" [value]="value() ?? ''" (change)="valueChange.emit($any($event.target).value.trim())" [attr.aria-label]="label()">
    </span>`,
  styles: `
    .color-field { display: flex; gap: var(--space-1); align-items: center; }
    input[type=color] { width: 32px; height: var(--control-height); padding: 1px; flex: none; }
    input[type=text] { flex: 1; min-width: 0; font-family: var(--font-mono); }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ColorFieldComponent {
  value = input<string | undefined>();
  label = input('');
  valueChange = output<string>();

  /** The picker needs #rrggbb; other values show black there and stay editable as text. */
  hex = computed(() => {
    const value = (this.value() ?? '').trim();
    if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
    return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : '#000000';
  });
}
