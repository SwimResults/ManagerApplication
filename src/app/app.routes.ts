import {Routes} from '@angular/router';
import {MainComponent} from './layout/main/main.component';
import {LiveTimingOldViewComponent} from './content/live-timing/live-timing-old-view/live-timing-old-view.component';
import {ImportViewComponent} from './content/import/import-view/import-view.component';
import {EventListViewComponent} from './content/event/event-list-view/event-list-view.component';
import {AuthComponent} from './content/auth/auth.component';
import {LogoutComponent} from './content/auth/logout/logout.component';
import {EventViewComponent} from './content/event/event-view/event-view.component';
import {DisplayWindowComponent} from './display/window/display-window.component';
import {LiveTimingComTestComponent} from './content/live-timing/live-timing-com-test/live-timing-com-test.component';
import {LiveTimingOmegaComponent} from './content/live-timing/live-timing-omega/live-timing-omega.component';
import {AutoImportViewComponent} from './content/import/auto-import-view/auto-import-view.component';
import {LiveTimingManualComponent} from './content/live-timing/live-timing-manual/live-timing-manual.component';
import {MeetingListComponent} from './content/meeting/meeting-list/meeting-list.component';
import {MeetingEditComponent} from './content/meeting/meeting-edit/meeting-edit.component';
import {MeetingCreateComponent} from './content/meeting/meeting-create/meeting-create.component';
import {LineupViewComponent} from './lineup/ui/lineup-view.component';
import {adminGuard} from './core/guard/admin.guard';
import {FileListComponent} from './content/files/file-list/file-list.component';

export let routes: Routes;
routes = [
    // Display route MUST be first to match before default route
    {
        path: "com-test",
        component: LiveTimingComTestComponent
    },
    {path: "display", component: DisplayWindowComponent},
    {path: "display/:profileId", component: DisplayWindowComponent},
    // lazy: the settings page is not needed at startup
    {path: "display-setup", loadComponent: () => import('./display/settings/display-settings.component').then(m => m.DisplaySettingsComponent)},
    {
        path: "old",
        component: LiveTimingOldViewComponent
    },
    {path: 'omega', component: LiveTimingOmegaComponent},
    {path: 'manual', component: LiveTimingManualComponent},
    {path: 'auth', component: AuthComponent},
    {path: 'auth/logout', component: LogoutComponent},
    {path: "import", component: ImportViewComponent},
    {path: "auto-import", component: AutoImportViewComponent},
    {path: "schedule", component: EventListViewComponent},
    { path: "event/:event_number",  component: EventViewComponent },
    // start list rules and own style per start, per event
    {path: "lineup", component: LineupViewComponent},
    {path: "lineup/:event_number", component: LineupViewComponent},
    // the selected meeting (header) and the guided creation for managers; the full list is the admins' tool
    {path: "meeting", component: MeetingEditComponent, data: {current: true}},
    // the selected meeting's file list in the apps (managers of the meeting, admins)
    {path: "files", component: FileListComponent},
    {path: "new-meeting", component: MeetingCreateComponent},
    {path: "meetings", component: MeetingListComponent, canActivate: [adminGuard]},
    {path: "meetings/new", component: MeetingEditComponent},
    {path: "meetings/:id", component: MeetingEditComponent},
    {
        path: "",
        pathMatch: "full",
        component: MainComponent
    },
];
