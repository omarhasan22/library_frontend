import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';

import { AdminUser, UsersService } from '../../services/users.service';
import { AuthService, ONLINE_LIBRARY_PERMISSION } from '../../services/auth.service';
import { ToastService } from '../../shared/services/toast.service';

type State = { kind: 'loading' } | { kind: 'ok'; users: AdminUser[]; total: number; totalPages: number } | { kind: 'error' };

/**
 * /admin/users — the users, and who may open the online library. Admins always can (shown, not editable);
 * for everyone else the switch grants or revokes the 'online_library' permission immediately.
 */
@Component({
  selector: 'app-admin-users',
  templateUrl: './admin-users.component.html',
  styleUrls: ['./admin-users.component.css'],
  standalone: false
})
export class AdminUsersComponent implements OnInit, OnDestroy {
  readonly pageSize = 20;
  state: State = { kind: 'loading' };
  search = '';
  page = 1;
  /** Users whose permission is being saved. */
  saving = new Set<string>();
  currentUserId = '';

  private search$ = new Subject<string>();
  private reload$ = new Subject<void>();
  private subs = new Subscription();

  constructor(private users: UsersService, private auth: AuthService, private toast: ToastService) {}

  ngOnInit(): void {
    this.currentUserId = this.auth.currentUser?._id || this.auth.currentUser?.id || '';
    this.subs.add(this.search$.pipe(debounceTime(300), distinctUntilChanged()).subscribe(() => {
      this.page = 1;
      this.reload$.next();
    }));
    this.subs.add(this.reload$.pipe(
      switchMap(() => {
        this.state = { kind: 'loading' };
        return this.users.list(this.search, this.page, this.pageSize).pipe(
          map(res => ({ kind: 'ok', users: res.users, total: res.total, totalPages: res.totalPages } as State)),
          catchError(() => of({ kind: 'error' } as State))
        );
      })
    ).subscribe(state => (this.state = state)));
    this.reload$.next();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  onSearch(value: string): void {
    this.search = value;
    this.search$.next(value.trim());
  }

  goToPage(page: number): void {
    this.page = page;
    this.reload$.next();
  }

  reload(): void {
    this.reload$.next();
  }

  hasOnline(user: AdminUser): boolean {
    return (user.permissions || []).includes(ONLINE_LIBRARY_PERMISSION);
  }

  toggleOnline(user: AdminUser, event: Event): void {
    const grant = (event.target as HTMLInputElement).checked;
    const permissions = grant
      ? [...new Set([...(user.permissions || []), ONLINE_LIBRARY_PERMISSION])]
      : (user.permissions || []).filter(p => p !== ONLINE_LIBRARY_PERMISSION);
    this.saving.add(user._id);
    this.users.setPermissions(user._id, permissions).subscribe({
      next: updated => {
        this.saving.delete(user._id);
        user.permissions = updated.permissions;
        this.toast.success(grant
          ? `أصبح بإمكان ${user.username} فتح المكتبة الإلكترونية`
          : `أُلغيت صلاحية المكتبة الإلكترونية عن ${user.username}`);
      },
      error: err => {
        this.saving.delete(user._id);
        (event.target as HTMLInputElement).checked = !grant;
        this.toast.apiError(err, 'تعذّر حفظ الصلاحية.');
      }
    });
  }

  trackById = (_: number, u: AdminUser) => u._id;
}
