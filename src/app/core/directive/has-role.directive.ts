import {DestroyRef, Directive, inject, Input, OnInit, TemplateRef, ViewContainerRef} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {AuthService} from '../service/auth.service';

/** Shows the element when the access token has at least one of the given Keycloak realm roles. */
@Directive({selector: '[srHasRole]'})
export class HasRoleDirective implements OnInit {
    private templateRef = inject<TemplateRef<unknown>>(TemplateRef);
    private viewContainer = inject(ViewContainerRef);
    private authService = inject(AuthService);
    private destroyRef = inject(DestroyRef);

    private wanted: string[] = [];
    private shown = false;

    @Input() set srHasRole(roles: string | string[]) {
        this.wanted = Array.isArray(roles) ? roles : [roles];
    }

    ngOnInit() {
        this.authService.roles.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(roles => {
            const show = this.wanted.some(role => roles.includes(role));
            if (show === this.shown) return;
            this.shown = show;
            this.viewContainer.clear();
            if (show) this.viewContainer.createEmbeddedView(this.templateRef);
        });
    }
}
