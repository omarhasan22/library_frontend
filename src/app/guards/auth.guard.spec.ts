import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { Observable, firstValueFrom, isObservable, of, throwError } from 'rxjs';
import { CanActivateFn } from '@angular/router';
import { adminGuard, onlineGuard, superadminGuard } from './auth.guard';
import { AuthService, User, hasOnlineAccess, isAdminRole, isSuperadmin, roleLabel } from '../services/auth.service';

const superadmin: User = { email: '', username: 's', role: 'superadmin' };
const admin: User = { email: '', username: 'a', role: 'admin' };
const onlineAdmin: User = { email: '', username: 'o', role: 'admin', permissions: ['online_library'] };
const plain: User = { email: '', username: 'u', role: 'user' };
const reader: User = { email: '', username: 'r', role: 'user', permissions: ['online_library'] };

describe('role helpers', () => {
  it('hasOnlineAccess: superadmins always, admins and users only with the permission', () => {
    expect(hasOnlineAccess(superadmin)).toBeTrue();
    expect(hasOnlineAccess(admin)).toBeFalse();
    expect(hasOnlineAccess(onlineAdmin)).toBeTrue();
    expect(hasOnlineAccess(plain)).toBeFalse();
    expect(hasOnlineAccess(reader)).toBeTrue();
    expect(hasOnlineAccess(null)).toBeFalse();
  });

  it('isAdminRole covers admins and superadmins; isSuperadmin only superadmins', () => {
    expect([superadmin, admin, plain, reader].map(isAdminRole)).toEqual([true, true, false, false]);
    expect([superadmin, admin, plain, null].map(isSuperadmin)).toEqual([true, false, false, false]);
    expect(['superadmin', 'admin', 'user', undefined].map(roleLabel)).toEqual(['مشرف عام', 'مشرف', 'مستخدم', 'مستخدم']);
  });
});

function runGuard(guard: CanActivateFn, auth: Partial<AuthService>, path: string): Promise<boolean | UrlTree> {
  TestBed.configureTestingModule({
    imports: [RouterTestingModule],
    providers: [{ provide: AuthService, useValue: auth }]
  });
  const result = TestBed.runInInjectionContext(() =>
    guard({} as ActivatedRouteSnapshot, { url: path } as RouterStateSnapshot));
  return isObservable(result) ? firstValueFrom(result as Observable<boolean | UrlTree>) : Promise.resolve(result as boolean | UrlTree);
}
const url = (r: boolean | UrlTree) => (r instanceof UrlTree ? TestBed.inject(Router).serializeUrl(r) : r);

describe('adminGuard and superadminGuard', () => {
  const as = (user: User | null) => ({ isAuthenticated: () => true, currentUser: user, settledUser: () => of(user) });

  it('adminGuard lets in admins', async () => {
    expect(await runGuard(adminGuard, as(admin), '/add-book')).toBeTrue();
  });

  it('adminGuard lets in superadmins', async () => {
    expect(await runGuard(adminGuard, as(superadmin), '/add-book')).toBeTrue();
  });

  it('adminGuard sends users home', async () => {
    expect(url(await runGuard(adminGuard, as(reader), '/add-book'))).toBe('/');
  });

  it('superadminGuard: only superadmins reach the users dashboard', async () => {
    expect(await runGuard(superadminGuard, as(superadmin), '/admin/users')).toBeTrue();
  });

  it('superadminGuard sends admins home', async () => {
    expect(url(await runGuard(superadminGuard, as(onlineAdmin), '/admin/users'))).toBe('/');
  });

  it('superadminGuard uses the refreshed profile, not the stored copy', async () => {
    // Stored at login as superadmin, then demoted: the re-read profile decides.
    const r = await runGuard(superadminGuard, { isAuthenticated: () => true, currentUser: superadmin, settledUser: () => of(admin) }, '/admin/users');
    expect(url(r)).toBe('/');
  });

  it('adminGuard: no profile at all sends to the login page', async () => {
    const r = await runGuard(adminGuard, { isAuthenticated: () => true, currentUser: null, settledUser: () => of(null) }, '/add-book');
    expect(url(r)).toBe('/login?returnUrl=%2Fadd-book');
  });

  it('superadminGuard sends visitors to the login page', async () => {
    expect(url(await runGuard(superadminGuard, { isAuthenticated: () => false }, '/admin/users'))).toBe('/login?returnUrl=%2Fadmin%2Fusers');
  });
});

describe('onlineGuard', () => {
  const run = (auth: Partial<AuthService>) => runGuard(onlineGuard, auth, '/online');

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

  it('refuses an admin who was not granted it', async () => {
    const r = await run({ isAuthenticated: () => true, loadUserData: () => of(admin), currentUser: admin });
    expect(url(r)).toBe('/');
  });

  it('falls back to the stored user when the profile cannot be loaded', async () => {
    const r = await run({
      isAuthenticated: () => true,
      loadUserData: () => throwError(() => new Error('offline')),
      currentUser: superadmin
    });
    expect(r).toBeTrue();
  });
});
