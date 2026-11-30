import {inject} from '@angular/core';
import {CanActivateFn, Router} from '@angular/router';
import {map, take} from 'rxjs';
import {AuthService} from '../service/auth.service';

/** Admin-only pages; everyone else lands on the current meeting instead. */
export const adminGuard: CanActivateFn = () => {
    const router = inject(Router);
    return inject(AuthService).roles.pipe(
        take(1),
        map(roles => roles.includes('admin') ? true : router.parseUrl('/meeting')),
    );
};
