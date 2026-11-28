import {Routes} from '@angular/router';
import {MainComponent} from './layout/main/main.component';
import {LiveTimingOldViewComponent} from './content/live-timing/live-timing-old-view/live-timing-old-view.component';
import {ImportViewComponent} from './content/import/import-view/import-view.component';
import {EventListViewComponent} from './content/event/event-list-view/event-list-view.component';
import {AuthComponent} from './content/auth/auth.component';
import {LogoutComponent} from './content/auth/logout/logout.component';
import {EventViewComponent} from './content/event/event-view/event-view.component';
import {WindowLiveTimingDisplayComponent} from './layout/window/window-live-timing-display/window-live-timing-display.component';
import {LiveTimingComTestComponent} from './content/live-timing/live-timing-com-test/live-timing-com-test.component';
import {LiveTimingOmegaComponent} from './content/live-timing/live-timing-omega/live-timing-omega.component';
import {AutoImportViewComponent} from './content/import/auto-import-view/auto-import-view.component';
import {LiveTimingManualComponent} from './content/live-timing/live-timing-manual/live-timing-manual.component';

export let routes: Routes;
routes = [
    // Display route MUST be first to match before default route
    {
        path: "com-test",
        component: LiveTimingComTestComponent
    },
    {
        path: "display",
        component: WindowLiveTimingDisplayComponent
    },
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
    {
        path: "",
        pathMatch: "full",
        component: MainComponent
    },
];
