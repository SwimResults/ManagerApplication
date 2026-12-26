import {Component, ChangeDetectionStrategy} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {BehaviorSubject} from 'rxjs';
import {AuthService} from '../service/auth.service';
import {HasRoleDirective} from './has-role.directive';
import {IsAdminDirective} from './is-admin.directive';

@Component({
    imports: [HasRoleDirective, IsAdminDirective],
    changeDetection: ChangeDetectionStrategy.Eager,
    template: `<span *srHasRole="['manager', 'admin']" class="managers">m</span><span *srIsAdmin class="admins">a</span>`
})
class HostComponent {}

describe('HasRoleDirective', () => {
    const roles = new BehaviorSubject<string[]>([]);

    beforeEach(() => {
        TestBed.configureTestingModule({providers: [{provide: AuthService, useValue: {roles}}]});
    });

    it('follows the realm roles', () => {
        const fixture = TestBed.createComponent(HostComponent);
        const el: HTMLElement = fixture.nativeElement;
        fixture.detectChanges();
        expect(el.querySelector('.managers')).toBeNull();
        expect(el.querySelector('.admins')).toBeNull();

        roles.next(['manager']);
        fixture.detectChanges();
        expect(el.querySelector('.managers')).not.toBeNull();
        expect(el.querySelector('.admins')).toBeNull();

        roles.next(['admin']);
        fixture.detectChanges();
        expect(el.querySelector('.managers')).not.toBeNull();
        expect(el.querySelector('.admins')).not.toBeNull();

        roles.next([]);
        fixture.detectChanges();
        expect(el.querySelector('.managers')).toBeNull();
    });
});
