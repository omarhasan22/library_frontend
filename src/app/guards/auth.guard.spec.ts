import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { Observable, firstValueFrom, isObservable, of, throwError } from 'rxjs';
import { onlineGuard } from './auth.guard';
import { AuthService, User, hasOnlineAccess } from '../services/auth.service';

describe('hasOnlineAccess', () => {
  it('admins always, users only with the permission', () => {
    expect(hasOnlineAccess({ email: '', username: 'a', role: 'admin' })).toBeTrue();
    expect(hasOnlineAccess({ email: '', username: 'u', role: 'user' })).toBeFalse();
    expect(hasOnlineAccess({ email: '', username: 'r', role: 'user', permissions: ['online_library'] })).toBeTrue();
    expect(hasOnlineAccess(null)).toBeFalse();
  });
});

describe('onlineGuard', () => {
  function run(auth: Partial<AuthService>): Promise<boolean | UrlTree> {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      providers: [{ provide: AuthService, useValue: auth }]
    });
    const result = TestBed.runInInjectionContext(() =>
      onlineGuard({} as ActivatedRouteSnapshot, { url: '/online' } as RouterStateSnapshot));
    return isObservable(result) ? firstValueFrom(result as Observable<boolean | UrlTree>) : Promise.resolve(result as boolean | UrlTree);
  }
  const url = (r: boolean | UrlTree) => (r instanceof UrlTree ? TestBed.inject(Router).serializeUrl(r) : r);

  it('sends visitors to the login page', async () => {
    const r = await run({ isAuthenticated: () => false });
    expect(url(r)).toBe('/login?returnUrl=%2Fonline');
  });

  it('lets in users with the permission (fresh profile)', async () => {
    const user: User = { email: '', username: 'r', permissions: ['online_library'] };
    const r = await run({ isAuthenticated: () => true, loadUserData: () => of(user), currentUser: null });
    expect(r).toBeTrue();
  });

  it('refuses users without it, even if the stored user still had it (revoked)', async () => {
    const r = await run({
      isAuthenticated: () => true,
      loadUserData: () => of({ email: '', username: 'u', permissions: [] } as User),
      currentUser: { email: '', username: 'u', permissions: ['online_library'] }
    });
    expect(url(r)).toBe('/');
  });

  it('falls back to the stored user when the profile cannot be loaded', async () => {
    const r = await run({
      isAuthenticated: () => true,
      loadUserData: () => throwError(() => new Error('offline')),
      currentUser: { email: '', username: 'a', role: 'admin' }
    });
    expect(r).toBeTrue();
  });
});
