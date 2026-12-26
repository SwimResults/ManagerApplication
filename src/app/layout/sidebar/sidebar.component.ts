import {Component, ChangeDetectionStrategy} from '@angular/core';
import {IconButtonComponent} from '../element/icon-button/icon-button.component';
import {ActiveViewModeDirective} from '../../core/directive/active-view-mode.directive';
import {TranslatePipe} from '@ngx-translate/core';
import {HasRoleDirective} from '../../core/directive/has-role.directive';

@Component({
    selector: 'app-sidebar',
    imports: [
        IconButtonComponent,
        ActiveViewModeDirective,
        TranslatePipe,
        HasRoleDirective
    ],
    templateUrl: './sidebar.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './sidebar.component.scss'
})
export class SidebarComponent {
}
