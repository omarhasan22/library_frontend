import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { filter } from 'rxjs/operators';
import { AuthService, User, hasOnlineAccess, isAdminRole, isSuperadmin, roleLabel } from '../services/auth.service';
import { ToastService } from '../shared/services/toast.service';
import { environment } from 'src/environments/environment';

interface NavLink { path: string; label: string; icon: string; }

/** Online links are active on their own page only, whatever its filters (?category=…). */
const ONLINE_ACTIVE = { paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored' } as const;

const USERS_LINK = '/admin/users';

/**
 * Site header. Sticky (not fixed), so pages need no top offset. Menus are plain disclosure buttons
 * driven by Angular: they close on navigation, on Esc (returning focus to their button) and on an
 * outside click. No Bootstrap JS involved.
 */
@Component({
  selector: 'app-navbar',
  templateUrl: './navbar.component.html',
  styleUrls: ['./navbar.component.css']
})
export class NavbarComponent implements OnInit, OnDestroy {
  @ViewChild('adminBtn') adminBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('accountBtn') accountBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('mobileBtn') mobileBtn?: ElementRef<HTMLButtonElement>;

  isLoggedIn = false;
  /** Admin or superadmin: the management menu. */
  isAdmin = false;
  /** Superadmin: the management menu also has the users dashboard. */
  isSuperadmin = false;
  roleLabel = '';
  /** Superadmins, and admins/users granted the online library, see the mode switch. */
  hasOnlineAccess = false;
  /** On /online/**: the header shows the online library's navigation. */
  isOnlineMode = false;
  currentUser: User | null = null;
  isScrolled = false;
  openMenu: 'admin' | 'account' | null = null;
  mobileOpen = false;
  showSearch = false;
  isAdminRoute = false;
  query = '';
  readonly borrowingEnabled = !!(environment as any).borrowingEnabled;

  private static readonly ALL_ADMIN_LINKS: NavLink[] = [
    { path: '/add-book', label: 'إضافة كتاب', icon: 'fa-plus' },
    { path: '/bulk-update', label: 'التحديث الجماعي', icon: 'fa-pen-to-square' },
    { path: '/authors', label: 'المؤلفون', icon: 'fa-user-pen' },
    { path: '/publishers', label: 'الناشرون', icon: 'fa-building' },
    { path: '/exports', label: 'التصدير', icon: 'fa-file-export' },
    { path: '/admin/display', label: 'شاشة العرض', icon: 'fa-tv' },
    { path: USERS_LINK, label: 'المستخدمون', icon: 'fa-users' },
    ...(environment as any).borrowingEnabled
      ? [{ path: '/admin/borrows', label: 'إدارة الاستعارات', icon: 'fa-book-open-reader' }]
      : []
  ];

  /** The management menu: a field set with the user (the users dashboard is for superadmins only). */
  adminLinks: NavLink[] = [];

  /**
   * The online library's own links (shown instead of the management links while in that mode).
   * A field, rebuilt only when the user changes: a getter returning new objects would make *ngFor
   * recreate the routerLinkActive links on every change detection, which never settles.
   */
  onlineLinks: NavLink[] = [];
  readonly onlineActive = ONLINE_ACTIVE;

  private subs = new Subscription();

  constructor(
    private authService: AuthService,
    private router: Router,
    private zone: NgZone,
    private host: ElementRef<HTMLElement>,
    private toast: ToastService
  ) {}

  get initial(): string {
    return (this.currentUser?.username || '؟').trim().charAt(0).toUpperCase();
  }

  ngOnInit(): void {
    this.subs.add(this.authService.currentUser$.subscribe(user => {
      this.currentUser = user;
      this.isLoggedIn = !!user;
      this.isAdmin = isAdminRole(user);
      this.isSuperadmin = isSuperadmin(user);
      this.roleLabel = roleLabel(user?.role);
      this.hasOnlineAccess = hasOnlineAccess(user);
      this.adminLinks = NavbarComponent.ALL_ADMIN_LINKS
        .filter(link => link.path !== USERS_LINK || this.isSuperadmin);
      this.onlineLinks = [
        { path: '/online', label: 'الرئيسية', icon: 'fa-house' },
        { path: '/online/books', label: 'الكتب', icon: 'fa-book' },
        { path: '/online/categories', label: 'الأقسام', icon: 'fa-layer-group' },
        ...(this.isAdmin ? [{ path: '/online/books/new', label: 'إضافة كتاب إلكتروني', icon: 'fa-plus' }] : [])
      ];
    }));

    this.updateForUrl(this.router.url);
    this.subs.add(this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => {
        this.openMenu = null;
        this.mobileOpen = false;
        this.updateForUrl(e.urlAfterRedirects);
      }));

    // Scroll fires constantly: listen outside Angular and only re-render when the state flips.
    this.zone.runOutsideAngular(() => window.addEventListener('scroll', this.onScroll, { passive: true }));
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
    window.removeEventListener('scroll', this.onScroll);
  }

  toggle(menu: 'admin' | 'account'): void {
    this.openMenu = this.openMenu === menu ? null : menu;
  }

  toggleMobile(): void {
    this.mobileOpen = !this.mobileOpen;
    this.openMenu = null;
  }

  search(event: Event): void {
    event.preventDefault();
    const q = this.query.trim();
    this.router.navigate([this.isOnlineMode ? '/online/books' : '/books'], q ? { queryParams: { q } } : {});
    this.query = '';
  }

  logout(): void {
    this.openMenu = null;
    this.authService.logout();
    this.toast.info('تم تسجيل الخروج');
    this.router.navigate(['/']);
  }

  skipToMain(event: Event): void {
    event.preventDefault();
    const main = document.getElementById('main');
    main?.focus();
    main?.scrollIntoView();
  }

  // pointerdown, not click: iOS Safari doesn't send a click to the document for taps on plain
  // (non-clickable) content, so a click listener left the menu open after an outside tap.
  @HostListener('document:pointerdown', ['$event'])
  onDocumentClick(event: Event): void {
    if (!this.openMenu) return;
    const menu = this.host.nativeElement.querySelector(`[data-menu="${this.openMenu}"]`);
    if (menu && !menu.contains(event.target as Node)) this.openMenu = null;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.openMenu) {
      const btn = this.openMenu === 'admin' ? this.adminBtn : this.accountBtn;
      this.openMenu = null;
      btn?.nativeElement.focus();
    } else if (this.mobileOpen) {
      this.mobileOpen = false;
      this.mobileBtn?.nativeElement.focus();
    }
  }

  private updateForUrl(url: string): void {
    const path = url.split(/[?#]/)[0];
    this.isOnlineMode = path === '/online' || path.startsWith('/online/');
    // Both home pages and both book lists have their own large search box.
    this.showSearch = !['/', '/books', '/online', '/online/books'].includes(path);
    this.isAdminRoute = NavbarComponent.ALL_ADMIN_LINKS.some(link => path === link.path || path.startsWith(link.path + '/'))
      || path.startsWith('/edit-book/');
  }

  private onScroll = (): void => {
    const scrolled = window.scrollY > 4;
    if (scrolled !== this.isScrolled) this.zone.run(() => (this.isScrolled = scrolled));
  };
}
