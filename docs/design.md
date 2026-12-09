# UI design

Last reviewed: 2026-11-29

The Manager is a desktop tool used during a meet, so the UI is dense and calm. It should read like a
native app (IDE, mail client), not like a website: no gradients, no large rounded cards, no shadows on panels,
no decorative colour. Colour is for state (running, error, selected) and the one accent action per area.

## Where the styles are

| File | Contents |
| --- | --- |
| [`src/styles/_tokens.scss`](../src/styles/_tokens.scss) | all colours, fonts, sizes, radii as CSS variables; light values plus a dark set for `prefers-color-scheme: dark` |
| [`src/styles/_controls.scss`](../src/styles/_controls.scss) | plain elements: `button` (+ `.primary`, `.danger`, `.ghost`, `.icon-only`, `.large`), `input`, `select`, `textarea`, checkboxes, tables, `.status-badge`, `.notice`, `details`, scrollbars, text helpers (`.muted`, `.faint`, `.small`, `.mono`) |
| [`src/styles/_page.scss`](../src/styles/_page.scss) | page layout: `.page`, `.page-header`/`.page-actions`, `.page-grid`/`.span-2`, `.form-grid`, `.button-row`, `.section-title`, `.service-list`/`.service-row`, `.kv`, `.log-box`, `.empty-state`, `.pane-header`, `table.data`, `.table-scroll` |
| [`src/styles.scss`](../src/styles.scss) | entry point; Angular Material theme (azure, system font, density) and token overrides, angular-split gutters |
| [`src/material.scss`](../src/material.scss) | Material component tweaks (dialogs, menus, snackbar, progress bar) |
| `src/colors.scss` | old SCSS colour variables; only unused WebApplication copies still use them |
| [`src/app/display/display.scss`](../src/app/display/display.scss) | live display styles (`srd-` classes, colours from the profile) and the bundled display fonts |

## Rules

- **Colours, sizes and fonts come from tokens** (`var(--text-muted)`, `var(--border)`, `var(--space-3)`, …).
  No hex values in component styles: they break dark mode. The only exception is the live display
  (`src/app/display/`), which takes all colours from its display profile instead.
- **Base font is the system UI font at 13px**; numbers use `font-variant-numeric: tabular-nums`, times use
  `var(--font-mono)`. Page titles are 15px/600, panel titles 12px/600, section titles 11px uppercase.
- **Use plain HTML controls** (`<button>`, `<input>`, `<select>`): they are styled globally. Add a class only for a
  variant. Use Material only where plain HTML is missing something (dialogs, slide toggle, radio groups,
  progress bar, tooltips).
- **One primary button per area**, for the main action (Start, Import, Save). Everything else is a default button;
  toolbar or panel-title actions are `.ghost`.
- **Status is a `.status-badge`**: a small flat tag (tinted background, coloured text) with a variant: `success`,
  `warning`, `danger`/`error`, `info`, or none (neutral). No dots, no pills: they read as generic web UI.
  Don't add a badge where the next control already says it (e.g. "not logged in" next to the login button).
  Messages under a heading are `.notice <variant>` with a `mat-icon`.
- **Panels are `<sr-group-box boxTitle="…">`**. Put title-bar actions in it with the `box-actions` attribute,
  and use `flush` for tables or lists that run edge to edge. Wrap every `table.data` in `<div class="table-scroll">`: the
  group box clips its content, so a table wider than the box would be cut off instead of scrolling sideways. A coloured left edge is `--box-accent` on the host.
- **Strings go through ngx-translate**, also for new labels and tooltips (`public/i18n/{de,en}.json`).

## Page skeleton

```html
<div class="page">
    <header class="page-header">
        <h1>{{ 'FEATURE.TITLE' | translate }}</h1>
        <div class="page-actions">
            <span class="status-badge success">Verbunden</span>
            <button (click)="refresh()"><mat-icon>refresh</mat-icon> Aktualisieren</button>
        </div>
    </header>

    <div class="page-grid">
        <sr-group-box boxTitle="Einstellungen">
            <div class="form-grid">
                <label for="port">Port</label>
                <input id="port" type="number" [(ngModel)]="port">
            </div>
            <div class="button-row end"><button class="primary">Speichern</button></div>
        </sr-group-box>

        <sr-group-box class="span-2" flush boxTitle="Läufe">
            <button box-actions class="ghost">Alle laden</button>
            <div class="table-scroll"><table class="data">…</table></div>
        </sr-group-box>
    </div>
</div>
```

## Theme

**View → Theme** in the Electron menu: System (default), Light or Dark, saved as `theme` in `settings.json`.
`main.js` sets `nativeTheme.themeSource`, which drives `prefers-color-scheme` in all windows, so the CSS only
needs the media query in `_tokens.scss`. The window background (`themeBackgroundColor()` in `main.js`) must match
`--page-bg` in both themes. In the browser (`npm run serve`) the OS setting decides.

## Shell

- **Header** (40px, `--chrome-bg`): app name, meeting `<select>` with the meeting's colour swatch, account.
- **Activity bar** (64px): `app-icon-button` with `icon`, short `label` and `tooltip`; active route gets the accent
  bar. Grouped by view mode with `<hr>`.
- **Status bar** (24px): meeting on the left, ALGE / OMEGA / SwimResults connection state and version on the right.
  State is an icon (`check`, `close`, `warning`, `sync`), as in an IDE status bar; only problems colour the text.
- **Panes:** the router outlet, the import pane (advanced/expert) and the live timing pane are split with
  angular-split (1px-look gutters, `[gutterSize]="5"`). Docked panes start with a `.pane-header`.

## Checking a change

`npm run serve` renders the UI in a browser (no Electron features). Check both themes (OS dark mode, or View → Theme
in Electron). The view mode can't be switched in the browser; to see advanced/expert pages
there, temporarily change the default in `view-mode.service.ts`.
