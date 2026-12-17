import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { AuthService, User, hasOnlineAccess, isAdminRole, isSuperadmin } from '../services/auth.service';

// These guards only shape navigation; the API enforces the same rules on every request.

// Logged-in users only; others go to the login page and come back afterwards.
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.isAuthenticated()
    ? true
    : router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

// A role check against the profile as re-read on this page load (a role a superadmin just changed
// applies at once), not the copy stored at login. Waits for that read on a fresh tab.
function roleGuard(allowed: (user: User | null | undefined) => boolean): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }
    return auth.settledUser().pipe(
      map(user => {
        if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
        return allowed(user) ? true : router.createUrlTree(['/']);
      })
    );
  };
}

// Admins and superadmins.
export const adminGuard: CanActivateFn = roleGuard(isAdminRole);

// Superadmins only: the users dashboard.
export const superadminGuard: CanActivateFn = roleGuard(isSuperadmin);

// Online library: superadmins, and admins/users with the 'online_library' permission. The profile is re-read on the
// way in, so a permission a superadmin just granted or revoked applies without logging out and in again.
// While offline / if that fails, the stored user decides (the API refuses anyway if it is stale).
export const onlineGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  return auth.loadUserData().pipe(
    map(user => (hasOnlineAccess(user) ? true : router.createUrlTree(['/']))),
    catchError(() => of(hasOnlineAccess(auth.currentUser) ? true : router.createUrlTree(['/'])))
  );
};
