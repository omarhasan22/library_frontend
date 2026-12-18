import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subscription, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { BookService, LocationSummary } from '../services/book.service';
import { AuthService, isAdminRole } from '../services/auth.service';
import { OnlineLibraryService } from '../services/online-library.service';
import { Book } from '../models/book.model';
import { TaxCategory, TaxonomyService, subjectTree } from '../shared/services/taxonomy.service';
import { joinNames } from '../shared/utils/arabic';
import { ListReturnService } from '../books/list-return.service';
import { LibraryMode, libraryMode } from '../shared/library-mode';

type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'error' };

interface RoomTile {
  room: string;
  count: number;
  share: number; // 0..100 of the largest room, for the bar
  walls: { wall: string; count: number }[];
}

/** A section tile, worked out once when the sections load (not on every change detection). */
interface CategoryTile extends TaxCategory {
  /** Its first subjects, largest first. Online: the first level only ("X", not "X - Y"). */
  topSubjects: string;
  /** How many subjects it lists. Online: the first level (the rest open under them). */
  subjectsShown: number;
  /** Catalogue: its books. Online: the sections page opened on it, to browse its subjects first. */
  link: string;
  params: Record<string, string>;
}

interface HomeStats {
  totalBooks: number;
  /** The catalogue's third figure: authors and editors. */
  totalAuthors?: number;
}

/** Old /online?… catalogue links (before the online home page) now open the online book list. */
const ONLINE_LIST_PARAMS = ['q', 'category', 'subject', 'author', 'vis', 'sort', 'page'];

/**
 * Home — the library portal: search first, then the library map (rooms and stands), the sections
 * (الأقسام) with real book counts, recent additions, and a short "how to find a book" guide.
 * Each section loads on its own, so one slow or failing request never blanks the whole page.
 *
 * The same page is the online library's home (/online, route data scope 'online'): its own books,
 * sections and search, and no shelf locations (no map, no location codes; the guide is about reading).
 * Its section tiles open the sections page on that section, to browse its subjects level by level.
 */
@Component({
  selector: 'app-home',
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.css']
})
export class HomeComponent implements OnInit, OnDestroy {
  readonly mode: LibraryMode;
  query = '';
  isAdmin = false;

  stats: Load<HomeStats> = { state: 'loading' };
  categories: Load<CategoryTile[]> = { state: 'loading' };
  rooms: Load<{ tiles: RoomTile[]; unassigned: number }> = { state: 'loading' };
  recent: Load<Book[]> = { state: 'loading' };
  /** Online library: the subjects (every level) that hold books, the third figure under the search. */
  subjectCount: number | null = null;

  readonly adminActions: { path: string; label: string; hint: string; icon: string; params?: Record<string, string> }[];

  private subs = new Subscription();

  constructor(
    private bookService: BookService,
    private online: OnlineLibraryService,
    private taxonomyService: TaxonomyService,
    private authService: AuthService,
    private listReturn: ListReturnService,
    private router: Router,
    private route: ActivatedRoute
  ) {
    this.mode = libraryMode(route);
    this.adminActions = this.mode.isOnline
      ? [
          { path: '/online/books/new', label: 'إضافة كتاب إلكتروني', hint: 'بياناته وملفات PDF', icon: 'fa-plus' },
          { path: '/online/books', params: { vis: 'missing' }, label: 'بلا ملف بعد', hint: 'سجلات تنتظر ملف PDF', icon: 'fa-file-circle-question' },
          { path: '/online/books', params: { vis: 'online_only' }, label: 'للمكتبة الإلكترونية فقط', hint: 'الكتب غير الظاهرة في الفهرس العام', icon: 'fa-lock' }
        ]
      : [
          { path: '/add-book', label: 'إضافة كتاب', hint: 'فهرسة كتاب جديد', icon: 'fa-plus' },
          { path: '/bulk-update', label: 'التحديث الجماعي', hint: 'تعديل قسم أو موضوع رفٍّ كامل', icon: 'fa-pen-to-square' },
          { path: '/exports', label: 'التصدير', hint: 'ملفات Excel للفهرس والمواقع', icon: 'fa-file-export' },
          { path: '/admin/display', label: 'شاشة العرض', hint: 'شرائح شاشة المكتبة', icon: 'fa-tv' }
        ];
  }

  ngOnInit(): void {
    if (this.mode.isOnline && this.redirectOldCatalogueLink()) return;
    this.subs.add(this.authService.currentUser$.subscribe(user => (this.isAdmin = isAdminRole(user))));
    this.loadStats();
    this.loadCategories();
    if (!this.mode.isOnline) this.loadRooms();
    this.loadRecent();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  // ---------- data ----------

  loadStats(): void {
    this.stats = { state: 'loading' };
    const source: Observable<HomeStats | null> = this.mode.isOnline
      // Every book in the online library (one row is enough: the total comes with it).
      ? this.online.list({}, 1, 1).pipe(map(page => ({ totalBooks: page.filteredCount || 0 })))
      : this.bookService.getStatistics().pipe(map(s => ({ totalBooks: s.totalBooks, totalAuthors: s.totalAuthors })));
    source.pipe(catchError(() => of(null))).subscribe(s => {
      this.stats = s ? { state: 'ok', data: s } : { state: 'error' };
    });
  }

  loadCategories(): void {
    this.categories = { state: 'loading' };
    this.subjectCount = null;
    this.taxonomyService.load(this.mode.scope).pipe(catchError(() => of(null))).subscribe(tax => {
      if (!tax) { this.categories = { state: 'error' }; return; }
      // Home shows the sections that hold books (all of them when the API has no counts);
      // the categories page lists every section.
      const list = [...tax.categories]
        .filter(c => c.booksCount === undefined || c.booksCount > 0)
        .sort((a, b) => (b.booksCount ?? 0) - (a.booksCount ?? 0))
        .map(c => this.toTile(c));
      this.categories = { state: 'ok', data: list };
      this.subjectCount = new Set(list.flatMap(c => c.subjects.filter(s => (s.booksCount ?? 1) > 0).map(s => s._id))).size;
    });
  }

  loadRooms(): void {
    this.rooms = { state: 'loading' };
    this.bookService.getLocationSummary().pipe(catchError(() => of(null as LocationSummary | null))).subscribe(summary => {
      if (!summary) { this.rooms = { state: 'error' }; return; }
      const max = Math.max(1, ...summary.rooms.map(r => r.count));
      const tiles = summary.rooms.map(r => ({ ...r, share: Math.max(4, Math.round((r.count / max) * 100)) }));
      this.rooms = { state: 'ok', data: { tiles, unassigned: summary.unassigned } };
    });
  }

  loadRecent(): void {
    this.recent = { state: 'loading' };
    const source: Observable<Book[]> = this.mode.isOnline
      ? this.online.list({ sort: 'recent' }, 1, 6).pipe(map(page => page.books || []))
      : this.bookService.getRecentBooks(6);
    source.pipe(catchError(() => of(null as Book[] | null))).subscribe(books => {
      this.recent = books ? { state: 'ok', data: books } : { state: 'error' };
    });
  }

  // ---------- view helpers ----------

  /** The four largest sections, as quick suggestions under the search box. */
  get suggestions(): CategoryTile[] {
    return this.categories.state === 'ok' ? this.categories.data.filter(c => (c.booksCount ?? 1) > 0).slice(0, 4) : [];
  }

  get categoryCount(): number | null {
    return this.categories.state === 'ok' ? this.categories.data.length : null;
  }

  /** "ركن الفقه الإسلامي" -> { eyebrow: 'ركن', name: 'الفقه الإسلامي' } so the distinctive part leads. */
  splitTitle(title: string): { eyebrow: string; name: string } {
    const m = /^(الركن|ركن)\s+(.+)$/.exec(title.trim());
    return m ? { eyebrow: m[1], name: m[2] } : { eyebrow: '', name: title };
  }

  names(list: unknown): string {
    return joinNames(list, '');
  }

  rememberBook(id?: string): void {
    // The catalogue's list highlights the book you come back from; the online list has no such return.
    if (id && !this.mode.isOnline) this.listReturn.rememberBook(id);
  }

  search(event: Event): void {
    event.preventDefault();
    const q = this.query.trim();
    this.router.navigate([this.mode.books], q ? { queryParams: { q } } : {});
  }

  trackById = (_: number, item: { _id?: string }) => item._id;
  trackByRoom = (_: number, item: RoomTile) => item.room;

  private toTile(c: TaxCategory): CategoryTile {
    if (this.mode.isOnline) {
      const tree = subjectTree(c.subjects);
      return {
        ...c,
        topSubjects: tree.filter(s => (s.totalCount ?? 1) > 0).slice(0, 3).map(s => s.title).join('، '),
        subjectsShown: tree.length,
        link: this.mode.categories,
        params: { open: c._id }
      };
    }
    return {
      ...c,
      topSubjects: c.subjects.filter(s => (s.booksCount ?? 1) > 0).slice(0, 3).map(s => s.title).join('، '),
      subjectsShown: c.subjects.length,
      link: this.mode.books,
      params: { category: c._id }
    };
  }

  /** /online?q=… (a search or filter link from before this page existed): open it in the book list. */
  private redirectOldCatalogueLink(): boolean {
    const params = this.route.snapshot.queryParams;
    if (!ONLINE_LIST_PARAMS.some(k => params[k] !== undefined && params[k] !== '')) return false;
    this.router.navigate([this.mode.books], { queryParams: params, replaceUrl: true });
    return true;
  }
}
