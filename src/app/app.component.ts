import {Component, inject, OnInit, OnDestroy, ChangeDetectionStrategy} from '@angular/core';
import {Router, RouterOutlet, NavigationEnd} from '@angular/router';
import {FormsModule} from '@angular/forms';
import {SidebarComponent} from './layout/sidebar/sidebar.component';
import {StatusBarComponent} from './layout/status-bar/status-bar.component';
import {HeaderComponent} from './layout/header/header.component';
import {MatIconRegistry} from '@angular/material/icon';
import {SplitAreaComponent, SplitComponent} from 'angular-split';
import {LiveTimingViewComponent} from './content/live-timing/live-timing-view/live-timing-view.component';
import {ImportStreamViewComponent} from './content/import/import-stream-view/import-stream-view.component';
import {CommonModule} from '@angular/common';
import {filter, Subscription} from 'rxjs';
import {ActiveViewModeDirective} from './core/directive/active-view-mode.directive';
import {DisplayDataService, isDisplayUrl} from './display/service/display-data.service';
import {LineupPromptService} from './lineup/service/lineup-prompt.service';
import {LineupRulesService} from './lineup/service/lineup-rules.service';
import {MeetingSettingsSyncService} from './core/settings-sync/meeting-settings-sync.service';
import {DisplayConfigService} from './display/service/display-config.service';
import {ReleaseNotesService} from './core/release-notes/release-notes.service';

@Component({
  selector: 'app-root',
    imports: [CommonModule, RouterOutlet, FormsModule, SidebarComponent, StatusBarComponent, HeaderComponent, SplitComponent, SplitAreaComponent, LiveTimingViewComponent, ImportStreamViewComponent, ActiveViewModeDirective],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: true
})
export class AppComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private displayData = inject(DisplayDataService);
  private lineupPrompt = inject(LineupPromptService);
  private lineupRules = inject(LineupRulesService);
  private settingsSync = inject(MeetingSettingsSyncService);
  private displayConfig = inject(DisplayConfigService);
  private releaseNotes = inject(ReleaseNotesService);

  isDisplayMode = false;
  private navigationSubscription?: Subscription;

  constructor(
    iconRegistry: MatIconRegistry
  ) {
    iconRegistry.setDefaultFontSetClass("material-symbols-rounded");
  }

  ngOnInit() {
    // Builds the display model; skips itself in display windows.
    this.displayData.start();
    // Offers to prepare the next heat of a start list rule; also main window only.
    this.lineupPrompt.start();
    // Display profiles follow the selected meeting; main window only (display windows read it from the file).
    this.displayConfig.followCurrentMeeting();
    // Syncs the meeting's settings (start list rules, display profiles) with the server; main window only.
    this.settingsSync.register(this.lineupRules);
    this.settingsSync.register(this.displayConfig);
    this.settingsSync.start();
    // Shows the release notes of a new version once; main window only.
    void this.releaseNotes.showOnStart();

    console.log('[AppComponent] ngOnInit - Current router URL:', this.router.url);

    // Initial check
    this.isDisplayMode = isDisplayUrl(this.router.url);
    console.log('[AppComponent] ngOnInit - Initial display mode:', this.isDisplayMode);

    // Subscribe to route changes
    this.navigationSubscription = this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe((event: NavigationEnd) => {
        this.isDisplayMode = isDisplayUrl(event.urlAfterRedirects);
        console.log('[AppComponent] Route change - URL:', event.url, '-> Display mode:', this.isDisplayMode);
      });
  }

  ngOnDestroy() {
    if (this.navigationSubscription) {
      this.navigationSubscription.unsubscribe();
    }
  }
}
