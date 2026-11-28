import {Component} from '@angular/core';
import {IconButtonComponent} from '../element/icon-button/icon-button.component';
import {ActiveViewModeDirective} from '../../core/directive/active-view-mode.directive';
import {TranslatePipe} from '@ngx-translate/core';

@Component({
    selector: 'app-sidebar',
    imports: [
        IconButtonComponent,
        ActiveViewModeDirective,
        TranslatePipe
    ],
    templateUrl: './sidebar.component.html',
    styleUrl: './sidebar.component.scss'
})
export class SidebarComponent {
}
