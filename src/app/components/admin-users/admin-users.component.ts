import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subject, Subscription, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';

import { AccessFilter, AdminUser, AssignableRole, UsersService, UsersSummary } from '../../services/users.service';
import { AuthService, ONLINE_LIBRARY_PERMISSION, roleLabel } from '../../services/auth.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { ToastService } from '../../shared/services/toast.service';

type State = { kind: 'loading' } | { kind: 'ok'; users: AdminUser[]; total: number; totalPages: number } | { kind: 'error' };

/**
 * /admin/users (superadmin only) — the users dashboard: counts, who manages the library (admin / user),
 * and who may open the online library. Superadmins always have everything and aren't editable here;
 * for everyone else, the role and the 'online_library' permission change immediately.
 */
@Component({
  selector: 'app-admin-users',
  templateUrl: './admin-users.component.html',
  styleUrls: ['./admin-users.component.css'],
  standalone: false
})
export class AdminUsersComponent implements OnInit, OnDestroy {
  readonly pageSize = 20;
  readonly roleLabel = roleLabel;
  state: State = { kind: 'loading' };
  /** Kept across reloads so the tiles don't flicker while the list loads. */
  summary: UsersSummary | null = null;
  search = '';
  access: AccessFilter = '';
  page = 1;
  /** Users whose permission or role is being saved. */
  saving = new Set<string>();
  currentUserId = '';

  private search$ = new Subject<string>();
  private reload$ = new Subject<void>();
  private subs = new Subscription();

  constructor(
    private users: UsersService,
    private auth: AuthService,
    private confirm: ConfirmService,
    private toast: ToastService
  ) {}

  get adminsCount(): number | null {
    return this.summary ? this.summary.admins + this.summary.superadmins : null;
  }

  ngOnInit(): void {
    this.currentUserId = this.auth.currentUser?._id || this.auth.currentUser?.id || '';
    this.subs.add(this.search$.pipe(debounceTime(300), distinctUntilChanged()).subscribe(() => {
      this.page = 1;
      this.reload$.next();
    }));
    this.subs.add(this.reload$.pipe(
      switchMap(() => {
        this.state = { kind: 'loading' };
        return this.users.list({ search: this.search, access: this.access, page: this.page, limit: this.pageSize }).pipe(
          map(res => {
            this.summary = res.summary;
            return { kind: 'ok', users: res.users, total: res.total, totalPages: res.totalPages } as State;
          }),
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

  setAccess(access: AccessFilter): void {
    if (access === this.access) return;
    this.access = access;
    this.page = 1;
    this.reload$.next();
  }

  goToPage(page: number): void {
    this.page = page;
    this.reload$.next();
  }

  reload(): void {
    this.reload$.next();
  }

  isSelf(user: AdminUser): boolean {
    return user._id === this.currentUserId;
  }

  /** Superadmins (yourself included) are changed only with the backend script, never from here. */
  canEditRole(user: AdminUser): boolean {
    return user.role !== 'superadmin' && !this.isSelf(user);
  }

  hasOnline(user: AdminUser): boolean {
    return (user.permissions || []).includes(ONLINE_LIBRARY_PERMISSION);
  }

  toggleOnline(user: AdminUser, event: Event): void {
    const input = event.target as HTMLInputElement;
    const grant = input.checked;
    const permissions = grant
      ? [...new Set([...(user.permissions || []), ONLINE_LIBRARY_PERMISSION])]
      : (user.permissions || []).filter(p => p !== ONLINE_LIBRARY_PERMISSION);
    this.saving.add(user._id);
    this.users.setPermissions(user._id, permissions).subscribe({
      next: updated => {
        this.saving.delete(user._id);
        user.permissions = updated.permissions;
        if (this.summary) this.summary = { ...this.summary, withOnlineAccess: this.summary.withOnlineAccess + (grant ? 1 : -1) };
        this.toast.success(grant
          ? `أصبح بإمكان ${user.username} فتح المكتبة الإلكترونية`
          : `أُلغيت صلاحية المكتبة الإلكترونية عن ${user.username}`);
      },
      error: err => {
        this.saving.delete(user._id);
        input.checked = !grant;
        this.toast.apiError(err, 'تعذّر حفظ الصلاحية.');
      }
    });
  }

  async changeRole(user: AdminUser, event: Event): Promise<void> {
    const select = event.target as HTMLSelectElement;
    const role = select.value as AssignableRole;
    if (role === user.role) return;
    const promote = role === 'admin';
    const ok = await this.confirm.ask(promote
      ? {
          title: `جعل ${user.username} مشرفاً؟`,
          message: 'سيتمكن من إضافة الكتب وتعديلها وحذفها، والتحديث الجماعي، والتصدير، وإدارة المؤلفين والناشرين وشاشة العرض. '
            + 'وصوله إلى المكتبة الإلكترونية لا يتغيّر: يُمنح من عمود «المكتبة الإلكترونية».',
          confirmText: 'جعله مشرفاً'
        }
      : {
          title: `إلغاء إشراف ${user.username}؟`,
          message: 'سيعود مستخدماً عادياً ولن يتمكن من إدارة الكتب. صلاحية المكتبة الإلكترونية تبقى كما هي.',
          confirmText: 'إلغاء الإشراف',
          tone: 'danger'
        });
    if (!ok) {
      select.value = user.role;
      return;
    }
    this.saving.add(user._id);
    this.users.setRole(user._id, role).subscribe({
      next: updated => {
        this.saving.delete(user._id);
        user.role = updated.role;
        if (this.summary) this.summary = { ...this.summary, admins: this.summary.admins + (promote ? 1 : -1) };
        this.toast.success(promote ? `أصبح ${user.username} مشرفاً` : `أصبح ${user.username} مستخدماً عادياً`);
      },
      error: err => {
        this.saving.delete(user._id);
        select.value = user.role;
        this.toast.apiError(err, 'تعذّر تغيير الدور.');
      }
    });
  }

  trackById = (_: number, u: AdminUser) => u._id;
}
