import {TestBed} from '@angular/core/testing';
import {ActivatedRouteSnapshot, provideRouter, Router, RouterStateSnapshot, UrlTree} from '@angular/router';
import {BehaviorSubject, firstValueFrom, Observable} from 'rxjs';
import {adminGuard} from './admin.guard';
import {AuthService} from '../service/auth.service';

describe('adminGuard', () => {
    const roles = new BehaviorSubject<string[]>([]);

    beforeEach(() => {
        TestBed.configureTestingModule({
            providers: [provideRouter([]), {provide: AuthService, useValue: {roles}}],
        });
    });

    const run = () => firstValueFrom(TestBed.runInInjectionContext(
        () => adminGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)) as Observable<boolean | UrlTree>);

    it('lets admins through', async () => {
        roles.next(['admin']);
        expect(await run()).toBeTrue();
    });

    it('sends managers to the current meeting', async () => {
        roles.next(['manager']);
        const result = await run();
        expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/meeting');
    });
});
