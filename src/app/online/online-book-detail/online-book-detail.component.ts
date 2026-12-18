import { Component, OnDestroy, OnInit } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { Book, BookDocument, BookVisibility, volumeCount, volumeLabel } from '../../models/book.model';
import { AuthService, isAdminRole } from '../../services/auth.service';
import { OnlineLibraryService } from '../../services/online-library.service';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { pageTitle } from '../../app-title.strategy';
import { Crumb } from '../../shared/components/page-header/page-header.component';
import { formatFileSize } from '../file-size';

type State = { kind: 'loading' } | { kind: 'ok'; book: Book } | { kind: 'not-found' } | { kind: 'error' };
interface Detail { label: string; value: string | null; wide?: boolean; }
interface VolumeView { n: number; label: string; pages: number | null; size: string | null; }

/**
 * /online/books/:id — a book of the online library: cover, details (no shelf location), "read".
 * Admins also edit, delete, and switch it between public and online-only.
 */
@Component({
  selector: 'app-online-book-detail',
  templateUrl: './online-book-detail.component.html',
  styleUrls: ['./online-book-detail.component.css'],
  standalone: false
})
export class OnlineBookDetailComponent implements OnInit, OnDestroy {
  state: State = { kind: 'loading' };
  isAdmin = false;
  busy = false;

  private bookId = '';
  private subs = new Subscription();

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private online: OnlineLibraryService,
    private auth: AuthService,
    private title: Title,
    private toast: ToastService,
    private dialog: ConfirmService
  ) {}

  ngOnInit(): void {
    this.subs.add(this.auth.currentUser$.subscribe(u => (this.isAdmin = isAdminRole(u))));
    this.subs.add(this.route.paramMap.pipe(
      map(p => p.get('id') || ''),
      switchMap(id => {
        this.bookId = id;
        this.state = { kind: 'loading' };
        return this.load(id);
      })
    ).subscribe(state => this.setState(state)));
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  retry(): void {
    this.state = { kind: 'loading' };
    this.load(this.bookId).subscribe(state => this.setState(state));
  }

  crumbs(book: Book): Crumb[] {
    const crumbs: Crumb[] = [{ label: 'المكتبة الإلكترونية', link: '/online' }];
    if (book.category?._id) crumbs.push({ label: book.category.title || 'القسم', link: '/online/books', queryParams: { category: book.category._id } });
    crumbs.push({ label: book.title || 'كتاب' });
    return crumbs;
  }

  authors(book: Book): { _id?: string; name?: string }[] {
    return (book.authors || []).filter(a => a?.name);
  }

  details(book: Book): Detail[] {
    const num = (n?: number | null) => (n === null || n === undefined || (n as any) === '' ? null : String(n));
    const names = (list?: { name?: string; title?: string }[]) =>
      (list || []).map(x => x?.name || x?.title).filter(Boolean).join('، ') || null;
    // Totals over every volume (a one-PDF book is a list of one).
    const docs: BookDocument[] = book.documents || [];
    const pages = docs.reduce((n, d) => n + (d.pageCount || 0), 0);
    const size = docs.reduce((n, d) => n + (d.sizeBytes || 0), 0);
    const all: Detail[] = [
      { label: 'الناشر', value: names(book.publishers) },
      { label: 'المحقق', value: names(book.editors) },
      { label: 'الشارح', value: names(book.commentators) },
      { label: 'سنة النشر', value: num(book.publicationYear) },
      { label: 'رقم الطبعة', value: num(book.editionNumber) },
      { label: 'عدد الأجزاء', value: docs.length > 1 ? String(docs.length) : null },
      { label: 'عدد الصفحات', value: num(pages || book.pageCount) },
      { label: docs.length > 1 ? 'حجم الملفات' : 'حجم الملف', value: size ? formatFileSize(size) : null },
      { label: 'الوصف', value: (book.notes || '').trim() || null, wide: true }
    ];
    return all.filter(d => d.value !== null);
  }

  /** The volumes list, shown only when the book has more than one PDF. */
  volumes(book: Book): VolumeView[] {
    if (volumeCount(book) < 2) return [];
    return (book.documents || []).map((d, i) => ({
      n: i + 1,
      label: volumeLabel(d, i + 1),
      pages: d.pageCount || null,
      size: d.sizeBytes ? formatFileSize(d.sizeBytes) : null
    }));
  }

  /** volumes() builds new objects on every check: track by number so the rows aren't re-created. */
  readonly trackVolume = (_: number, v: VolumeView) => v.n;

  async toggleVisibility(book: Book): Promise<void> {
    const next: BookVisibility = book.visibility === 'online_only' ? 'public' : 'online_only';
    const ok = await this.dialog.ask(next === 'public'
      ? {
          title: 'جعل الكتاب عاماً؟',
          message: `سيظهر «${book.title}» في الموقع العام لكل الزوار، ويستطيع أي أحد قراءة ملفه دون تسجيل دخول.`,
          confirmText: 'اجعله عاماً', tone: 'primary'
        }
      : {
          title: 'قصر الكتاب على المكتبة الإلكترونية؟',
          message: `سيختفي «${book.title}» من الموقع العام، ولن يراه إلا من لهم صلاحية المكتبة الإلكترونية.`,
          confirmText: 'قصره على المكتبة الإلكترونية', tone: 'primary'
        });
    if (!ok || !book._id) return;
    this.busy = true;
    this.online.setVisibility(book._id, next).subscribe({
      next: updated => {
        this.busy = false;
        this.state = { kind: 'ok', book: updated };
        this.toast.success(next === 'public' ? 'أصبح الكتاب عاماً' : 'أصبح الكتاب خاصاً بالمكتبة الإلكترونية');
      },
      error: err => {
        this.busy = false;
        this.toast.apiError(err, 'تعذّر تغيير إتاحة الكتاب.');
      }
    });
  }

  async deleteBook(book: Book): Promise<void> {
    const ok = await this.dialog.ask({
      title: 'حذف هذا الكتاب؟',
      message: `«${book.title}» سيُحذف نهائياً مع ملف PDF الخاص به، ولا يمكن التراجع عن ذلك.`,
      confirmText: 'حذف الكتاب والملف',
      tone: 'danger'
    });
    if (!ok || !book._id) return;
    this.busy = true;
    this.online.delete(book._id).subscribe({
      next: () => {
        this.toast.success(`تم حذف «${book.title}»`);
        this.router.navigate(['/online/books']);
      },
      error: err => {
        this.busy = false;
        this.toast.apiError(err, 'تعذّر حذف الكتاب. حاول مرة أخرى.');
      }
    });
  }

  private load(id: string) {
    return this.online.get(id).pipe(
      map(book => (book ? ({ kind: 'ok', book } as State) : ({ kind: 'not-found' } as State))),
      catchError(err => of((err?.status === 404 || err?.status === 400 ? { kind: 'not-found' } : { kind: 'error' }) as State))
    );
  }

  private setState(state: State): void {
    this.state = state;
    if (state.kind === 'ok') this.title.setTitle(pageTitle(state.book.title || 'كتاب'));
    if (state.kind === 'not-found') this.title.setTitle(pageTitle('كتاب غير موجود'));
  }
}
