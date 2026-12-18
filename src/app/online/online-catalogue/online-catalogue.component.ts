import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Subscription, combineLatest, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { Book, BookVisibility, volumeCount } from '../../models/book.model';
import { BookService } from '../../services/book.service';
import { AuthService, isAdminRole } from '../../services/auth.service';
import { OnlineLibraryService } from '../../services/online-library.service';
import {
  EMPTY_TAXONOMY, TaxonomyService, TaxCategory, TaxSubject, subjectWithDescendants
} from '../../shared/services/taxonomy.service';
import { Crumb } from '../../shared/components/page-header/page-header.component';

interface CatalogueQuery {
  q: string;
  category: string;
  subject: string;
  author: string;
  /** 'missing' (admins only): online-only records still waiting for their PDF. */
  vis: BookVisibility | 'missing' | '';
  sort: '' | 'recent';
  page: number;
}

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; books: Book[]; total: number }
  | { kind: 'error' };

const PAGE_SIZE = 24;
/** The API's cap on ids in one filter (a subject and its own subjects). */
const MAX_FILTER_IDS = 200;

/**
 * /online/books — the online library's books: every book with a PDF (public and online-only, with a
 * badge), as covers. Search, filters (section, subject, author, visibility) and the page live in the URL:
 *   /online/books?q=…&category=<id>&subject=<id>&author=<id>&vis=online_only&sort=recent&page=2
 * A subject filter also covers the subjects filed under it ("X" includes "X - Y"), like its folder.
 * Admins also get vis=missing: the online-only records that have no PDF yet (seeded titles waiting
 * for their files), to check the titles before the PDFs arrive.
 */
@Component({
  selector: 'app-online-catalogue',
  templateUrl: './online-catalogue.component.html',
  styleUrls: ['./online-catalogue.component.css'],
  standalone: false
})
export class OnlineCatalogueComponent implements OnInit, OnDestroy {
  readonly pageSize = PAGE_SIZE;
  state: State = { kind: 'loading' };
  query: CatalogueQuery = this.parse(null);
  searchText = '';
  isAdmin = false;

  categories: TaxCategory[] = [];
  subjects: TaxSubject[] = [];
  authors: any[] = [];
  loadingAuthors = false;

  // Picker values (objects), kept in step with the ids in the URL.
  categoryValue: any = null;
  /** Subjects of the chosen section, listed first in the subject picker (kept stable between checks). */
  subjectIdsForCategory: string[] = [];
  subjectValue: any = null;
  authorValue: any = null;
  /** المكتبة الإلكترونية › الأقسام › <section> (opened on the sections page), to go back up the tree. */
  crumbs: Crumb[] = [];

  private subs = new Subscription();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private online: OnlineLibraryService,
    private books: BookService,
    private taxonomy: TaxonomyService,
    private auth: AuthService
  ) {}

  get totalPages(): number {
    return this.state.kind === 'ok' ? Math.max(1, Math.ceil(this.state.total / PAGE_SIZE)) : 1;
  }

  get hasFilters(): boolean {
    const q = this.query;
    return !!(q.q || q.category || q.subject || q.author || q.vis);
  }


  ngOnInit(): void {
    this.subs.add(this.auth.currentUser$.subscribe(u => (this.isAdmin = isAdminRole(u))));

    // The online library's own categories and subjects (D6), never the physical catalogue's. On
    // failure the filters stay empty and the list still works (a subject then matches itself only).
    const taxonomy$ = this.taxonomy.load('online').pipe(catchError(() => of(EMPTY_TAXONOMY)));

    this.loadingAuthors = true;
    this.subs.add(this.books.getPeopleByType('author').subscribe({
      next: people => {
        this.authors = people;
        this.loadingAuthors = false;
        this.syncPickers();
      },
      error: () => (this.loadingAuthors = false)
    }));

    this.subs.add(combineLatest([this.route.queryParamMap, taxonomy$]).pipe(
      map(([params, tax]) => {
        this.categories = tax.categories;
        this.subjects = tax.subjects;
        return this.parse(params);
      }),
      switchMap(query => {
        this.query = query;
        this.searchText = query.q;
        this.syncPickers();
        this.state = { kind: 'loading' };
        return this.online.list(this.listArgs(query), query.page, PAGE_SIZE).pipe(
          map(res => ({ kind: 'ok', books: res.books || [], total: res.filteredCount || 0 } as State)),
          catchError(() => of({ kind: 'error' } as State))
        );
      })
    ).subscribe(state => (this.state = state)));
  }

  /** Number of volumes, shown as a badge on the cover when there is more than one. */
  volumes(book: Book): number {
    return volumeCount(book);
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  search(event?: Event): void {
    event?.preventDefault();
    this.navigate({ q: this.searchText.trim() });
  }

  setCategory(value: any): void {
    // A new section clears a subject that doesn't belong to it.
    const category = value?._id || '';
    const cat = this.categories.find(c => c._id === category);
    const keepSubject = !cat || !this.query.subject || cat.subjects.some(s => s._id === this.query.subject);
    this.navigate({ category, subject: keepSubject ? this.query.subject : '' });
  }

  setSubject(value: any): void { this.navigate({ subject: value?._id || '' }); }
  setAuthor(value: any): void { this.navigate({ author: value?._id || '' }); }
  setVisibility(vis: BookVisibility | 'missing' | ''): void { this.navigate({ vis }); }
  setSort(sort: '' | 'recent'): void { this.navigate({ sort }); }
  goToPage(page: number): void { this.navigate({ page }, false); }

  clearFilters(): void {
    this.searchText = '';
    this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  retry(): void {
    this.state = { kind: 'loading' };
    this.online.list(this.listArgs(this.query), this.query.page, PAGE_SIZE).subscribe({
      next: res => (this.state = { kind: 'ok', books: res.books || [], total: res.filteredCount || 0 }),
      error: () => (this.state = { kind: 'error' })
    });
  }

  authorNames(book: Book): string {
    return (book.authors || []).map(a => a?.name).filter(Boolean).join('، ');
  }

  trackById = (_: number, book: Book) => book._id;

  private listArgs(query: CatalogueQuery) {
    return {
      q: query.q, categoryId: query.category, authorId: query.author,
      subjectId: subjectWithDescendants(this.subjects, query.subject).slice(0, MAX_FILTER_IDS).join(','),
      visibility: query.vis === 'missing' ? '' as const : query.vis,
      missingDocuments: query.vis === 'missing', sort: query.sort
    };
  }

  private navigate(changes: Partial<CatalogueQuery>, resetPage = true): void {
    const next = { ...this.query, ...changes, page: resetPage ? 1 : (changes.page ?? this.query.page) };
    this.router.navigate([], { relativeTo: this.route, queryParams: this.toParams(next) });
  }

  private toParams(q: CatalogueQuery): Record<string, string | number> {
    const params: Record<string, string | number> = {};
    if (q.q) params['q'] = q.q;
    if (q.category) params['category'] = q.category;
    if (q.subject) params['subject'] = q.subject;
    if (q.author) params['author'] = q.author;
    if (q.vis) params['vis'] = q.vis;
    if (q.sort) params['sort'] = q.sort;
    if (q.page > 1) params['page'] = q.page;
    return params;
  }

  private parse(params: ParamMap | null): CatalogueQuery {
    const get = (k: string) => (params?.get(k) || '').trim();
    const id = (k: string) => (/^[a-f\d]{24}$/i.test(get(k)) ? get(k) : '');
    const vis = get('vis');
    return {
      q: get('q'),
      category: id('category'),
      subject: id('subject'),
      author: id('author'),
      // 'missing' is an admin view; for anyone else the link falls back to every book.
      vis: vis === 'public' || vis === 'online_only' || (vis === 'missing' && this.isAdmin) ? vis : '',
      sort: get('sort') === 'recent' ? 'recent' : '',
      page: Math.max(1, parseInt(get('page'), 10) || 1)
    };
  }

  private syncPickers(): void {
    this.categoryValue = this.categories.find(c => c._id === this.query.category) || null;
    this.subjectValue = this.subjects.find(s => s._id === this.query.subject) || null;
    this.authorValue = this.authors.find(a => a._id === this.query.author) || null;
    const cat = this.categories.find(c => c._id === this.query.category);
    this.subjectIdsForCategory = cat ? cat.subjects.map(s => s._id) : [];
    this.crumbs = [
      { label: 'المكتبة الإلكترونية', link: '/online' },
      ...(cat ? [
        { label: 'الأقسام', link: '/online/categories' },
        { label: cat.title, link: '/online/categories', queryParams: { open: cat._id } }
      ] : []),
      { label: 'الكتب' }
    ];
  }
}
