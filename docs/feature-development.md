# Building new features

Last reviewed: 2026-11-30 (`@swimresults/angular` 0.3.0)

Read this before adding a page, a dialog or a new backend call. Process model, IPC and live timing are covered in
[architecture.md](architecture.md).

## Adding a page

1. **Component** in `src/app/content/<feature>/` (standalone, `sr-` selector, list its imports in `imports: [...]`).
2. **Route** in [`app.routes.ts`](../src/app/app.routes.ts), declared **before** the `""` route.
3. **Sidebar entry** in [`sidebar.component.html`](../src/app/layout/sidebar/sidebar.component.html):
   `<app-icon-button icon="<material symbol>" btnRouterLink="/<path>" tooltip="…">` in the matching `.group`
   (timing and output · the selected meeting · meetings in general · import · tools at the bottom). Put
   `*srActiveViewMode="['advanced', 'expert']"` (or `['expert']`) or `*srHasRole` directly on the button; a group
   that ends up empty hides itself, and visible groups get the divider line automatically. Pages about the selected
   meeting (like its file list) go into its group next to "Veranst."
4. **Current meeting:** subscribe to `CurrentMeetingService.currentMeeting` (a `MeetingImpl`). It starts as `{}`,
   so check `meeting.meet_id` before calling the API. Selecting another meeting navigates to `/`.
   [`meetingSelectedGuard`](../src/app/core/guard/meeting-selected.guard.ts) exists but no route uses it yet.
5. **Strings** through ngx-translate. Add keys to both `public/i18n/de.json` and `en.json`.
6. **Check:** `npx ng build --configuration development` (passes, with Sass `@import` deprecation warnings only). `npm run test:ci` runs the unit tests headless; `src/test.ts` already provides HTTP, router, translations, OAuth and the API config.

### Where the page renders

The router outlet doesn't get the whole window ([`app.component.html`](../src/app/app.component.html)):

```
┌ header (meeting select, login) ───────────────────────────────┐
│ side │ router-outlet (70% × 70%)       │ import stream (30%)   │  ← stream pane only in advanced/expert
│ bar  ├─────────────────────────────────┴───────────────────────┤
│      │ live timing view (30% height, always visible)          │
└ status bar (ALGE / OMEGA / SwimResults state, version) ───────┘
```

Pages need to scroll inside their area, and dense layouts work better than large cards. Display windows
(`#/display…`) render without the shell; see [display.md](display.md).

### Live display

To change what the projector/LED wall shows (columns, header items, scenes, profile fields, presets), follow the
recipes in [display.md](display.md#how-to-). The display has its own look and does not use the design tokens; its
settings page (`src/app/display/settings/`) follows the normal design rules. To show display controls on a page, add
`<sr-display-control compact/>`.

### View modes

`simple` / `advanced` / `expert`, switched in the Electron menu **View → View Mode** and persisted in
`settings.json`. In the template use `*srActiveViewMode="[...]"`, in code `ViewModeService.isAllowed([...])`.
Today simple shows ALGE/OMEGA live timing and the display settings (Anzeige), advanced adds manual timing, COM test and the schedule, and expert adds both imports.

## UI building blocks

Most layout comes from global classes (`.page`, `.page-header`, `.page-grid`, `.form-grid`, `.status-badge`,
`.notice`, …) and plain HTML controls; see [design.md](design.md) for the rules and a page skeleton.
Components in `src/app/layout/`:

| Element | Use |
| --- | --- |
| `group-box` | the panel: `<sr-group-box boxTitle>`, title-bar actions via the `box-actions` attribute, `flush` for edge-to-edge tables |
| `heading-row` | page header with `HeadingButton[]` (icon + label + callback); same look as `.page-header` |
| `panel` | titled panel with optional `heatForTimes` (event page start lists) |
| `element/icon-button` | activity-bar entry (`icon`, `label`, `tooltip`, `btnRouterLink`) |
| `heat-times`, `no-content`, `spinner`, `utc-date-time-input` | small display elements; the date/time input edits UTC values (heat times, incidents) |
| `content/starts` (`sr-start-list`, `start-list-tile` + `StartListTileConfig`) | start/result lists, as on the event page |

`list/*`, `nav/*`, `badge`, `file-icon`, `text-btn`, `flat-btn`, `icon-btn`, `vr`, `page-title`, `search-form` are
unused copies of the WebApplication's elements and haven't been restyled.

**Dialogs:** MatDialog components live in `src/app/content/dialog/`. Open them via
[`DialogService`](../src/app/core/service/dialog/dialog.service.ts), which passes the current meeting in and hands
the result to an optional `Subject`. **Snackbars:** `ui/snack-bar.service.ts` (default duration 2.5 s).

**Release notes:** a change users notice adds an item (German and English) to the `next` entry of
[`public/release-notes.json`](../public/release-notes.json); check with `npm run release-notes:check`. Format and
rules: [releases.md](releases.md).

## Auth and permissions

- Login is Keycloak PKCE ([`auth.service.ts`](../src/app/core/service/auth.service.ts)). The header lists only meetings
  whose `meet_id` is in the ID token's `events` claim, from
  [`MeetingListService`](../src/app/core/service/meeting-list.service.ts): managers and admins get
  `meeting/manage` (meetings under review too), everyone else the public list.
- Gate UI with `*srIsAuthed="true|false"` and by Keycloak realm role with `*srHasRole="'admin'"` or
  `*srHasRole="['manager', 'admin']"` (`*srIsAdmin` is short for the first). In code: `AuthService.roles` /
  `rolesValue`, read from the access token's `realm_access.roles`. `*srHasScope` looks at the granted OAuth scopes
  (`openid profile offline_access`), not at roles.
- **Meetings:** "Veranst." (`#/meeting`) edits the meeting selected in the header; "Neu" (`#/new-meeting`) is the
  guided creation (steps in `CREATE_STEPS`, `meeting-create.functions.ts`: how it works → new or continued → the
  form, embedded as `<sr-meeting-edit [embedded]="true">` → what's next). Add later steps (conditions, payment,
  questions that prefill fields) to that list. Only admins get the full list `#/meetings` (`adminGuard`) with its
  plain "Neu" form (`#/meetings/new`). Managers delete their meetings under review on the edit page. The meeting-service creates the Keycloak group
  `/manager/events/<meet_id>` with the creator in it, so the app refreshes the token right after creating (the
  `events` claim only changes with a new token). New meetings are `PENDING` until an admin approves them (list or
  edit page); only approved meetings are public. Admins can revoke an approval on the edit page (`REJECTED` + note).
  The iteration number is optional: the form suggests the series' highest + 1 and always sends the field (`0` = none).
  The edit page covers all editable meeting fields: data (links, live timing, FTP masks, push channel, sponsors),
  layout (logos, banner, colours), tags, warnings, `unpublished`. The organizer id stays as stored.
- Backend permissions (from `swimresults-api/specs/*.yaml`, `x-permission`):
  - `manager`: meeting, meeting series, event, incident and location writes, event certification (and the old `file` writes)
  - `meeting` (manager with the meeting in `events`): file management (`file/meet/:m/...`), heat times, heat start, start estimation dates, live data/message, corrections of results
  - `admin`: nearly all other writes (starts, heats, result imports, athletes, teams, age groups, notifications, …)
- Known bug: `POST heat/:id/time` (`meeting` permission) has no meeting id to check, so it fails for managers and only
  admins can edit heat times. See the workspace `docs/architecture.md`, "Known contract drift".

## Calling the backend

All REST calls go through [`@swimresults/angular`](https://github.com/SwimResults/swimresults-angular)
(`inject(EventService)` etc.). The JWT interceptor adds the token only for `api.swimresults.de`,
`api-dev.swimresults.de` and `localhost:8090`. Dev `environment.ts` points meeting/athlete/start/import at direct
localhost ports, which get **no token**. Use the gateway (`localhost:8090/<svc>/v1/`) or api-dev for authenticated calls.

**What the library offers** (0.2.0, abbreviated):

| Service | Methods |
| --- | --- |
| `MeetingService` | `getMeetings`, `getMeetingByMeetId`, `getMeetingById`, `getIncidentsByMeeting`; management: `getManageableMeetings`, `createMeeting`, `createIteration`, `updateMeeting`, `setApproval`, `deleteMeeting` |
| `MeetingSeriesService`, `LocationService` | list, get, create |
| `EventService` | `getEventsByMeeting`, `getEventsAsPartsByMeeting`, `getEventByMeetingAndNumber`, `updateEventCertification` |
| `IncidentService` | `addIncident`, `updateIncident`, `deleteIncident` |
| `FileService` | `getFileListByMeeting`, `getFileByMeetingAndName`, `getUrlFromMask`, `checkExistence`; management (0.5.0): `getFilesOfMeeting`, `addFile`, `updateFile`, `deleteFile`, `uploadFileContent` (multipart, progress), `isUploadAllowed`, `FILE_UPLOAD_EXTENSIONS`, `FILE_UPLOAD_MAX_SIZE` |
| `HeatService` | `getHeatsByMeeting`, `getEventHeatInfo`, `getCurrentAndNextHeat`, `getHeatsByMeetingForEventList`, `updateHeatTime` |
| `StartService` | starts by meeting / event / heat / lane / athlete, `getCurrentStarts`, `…AsResults`, `getStartStatsByMeeting` |
| `AthleteService`, `TeamService` | reads by meeting/team, paging, certificates |
| `ImportFileService` | `importFile`, `readToPdfBeforeImport`, SSE progress stream |
| `NotificationService`, `ReportService`, `UserService`, `DashboardService`, `EasyWkService` | user-service features, EasyWK live timing |

`LiveService` (`getLiveStatus`, `setMessage`, `clearMessage`) and `LiveStatusImpl` give the server-side live status
(workspace `docs/plans/live-status.md`).

**A route the library doesn't have yet** (most create/update/delete calls): add the method in `swimresults-angular`
first, tag a release, then bump `@swimresults/angular` here. For local testing, build the library and
`npm install ../../swimresults-angular/dist/angular` without committing that change (see the library README). For
`npm run test:ci`, install it packed instead (`npm pack` in `dist/angular`, then `npm install --no-save <tgz>`): the
symlinked copy resolves a second `@angular/core` from the library's `node_modules`, and many specs fail with NG0203.
If the route itself is new or re-permissioned, also update `swimresults-api/specs/<svc>.yaml`.

## Planned features (README) and what the backend has

| Planned feature | Backend routes | Library methods | Permission |
| --- | --- | --- | --- |
| Create/edit meetings: **done** (`#/meeting`, `#/new-meeting`, admins `#/meetings`); layout editing still missing | `POST/PUT/DELETE meeting`, `meeting/iteration/:id`, `meeting/approval/:id`, `meeting_series`, `location` | `MeetingService`, `MeetingSeriesService`, `LocationService` (0.3.0) | manager (`meeting` to edit, `admin` to approve) |
| Event management | `POST/PUT/DELETE event`, `POST event/import`; age groups `POST/PUT/DELETE age_group` | certification only | manager / admin (age groups) |
| Heat and participant management | `heat`, `start`, `registration` CRUD, `DELETE heat\|start/meet/:m/event/:e` | `updateHeatTime` only | admin (`meeting` for times) |
| Correct results: **done** (pencil on `#/event/:n`, `ResultEditDialogComponent`) | `PUT/DELETE start/meet/:m/start/:id/result`, `POST …/result/move` | `ResultCorrectionService` in this app; move it to the library's `StartService` with its next release | meeting |
| Schedule editing | `POST heat/meet/:m/events/start_estimation_date`, `POST incident/meet/:m/change_date` | missing | meeting / manager |
| DSV/LENEX import | `POST import/file` (extension `DSV`/`LEF`) | `importFile` (already in the manual import UI) | – |
| Check an import first: **done** ("Änderungen prüfen" on `#/import`, `ImportReportComponent`) | `POST import/file/preview`, same request as `import/file` | `ImportPreviewService` in this app; move it to the library's `ImportFileService` with its next release | manager with the meeting |
| File list editing: **done** (`#/files`) | `GET/POST file/meet/:m`, `PUT/DELETE file/meet/:m/:id`, `POST file/meet/:m/:id/upload` | `FileService` (0.5.0) | meeting |
| Certificate upload | `POST import/certificates`; `certificate` CRUD in athlete-service | missing | manager (import) / admin (CRUD) |
| Live message to the apps | `PUT/DELETE live/meet/:m/message` | `LiveService` (0.2.0) | meeting |
| Push notification to the meeting | `POST notification/meet/:m`, `notification/broadcast/meeting/:m` | `sendNotificationsForMeeting` | admin |

## Gotchas

- Many templates and some TS (e.g. `headingButtons` labels in `event-list.component.ts`, the import feature names)
  still have hard-coded German strings. Don't copy that, and translate strings you touch.
- Auto-import watchers live in memory only (`FileWatcherService` maps). They are lost on restart and not shared with
  the display window.
- Subscriptions are managed by hand (`Subscription` + `ngOnDestroy`). Follow the file's existing style, or use
  `takeUntilDestroyed()` in new components.
- Node/Electron APIs only through `ElectronService`, guarded by `isElectron`. Persisted app settings go through
  `main.js` IPC (see the checklist in architecture.md). For UI-only preferences, `localStorage` is fine
  (e.g. `currentMeeting`).
