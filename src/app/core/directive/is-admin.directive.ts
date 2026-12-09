import {Directive} from '@angular/core';
import {HasRoleDirective} from './has-role.directive';

/** Shows the element for users with the Keycloak realm role `admin`. */
@Directive({selector: '[srIsAdmin]'})
export class IsAdminDirective extends HasRoleDirective {
    constructor() {
        super();
        this.srHasRole = 'admin';
    }
}
