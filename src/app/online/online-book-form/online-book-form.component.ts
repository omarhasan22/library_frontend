import { Component, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subscription, forkJoin } from 'rxjs';
import { filter, switchMap, tap } from 'rxjs/operators';

import { Book, BookDocument, BookVisibility } from '../../models/book.model';
import { BookService } from '../../services/book.service';
import { MAX_PDF_MB, OnlineLibraryService } from '../../services/online-library.service';
import { TaxonomyService } from '../../shared/services/taxonomy.service';
import { ToastService } from '../../shared/services/toast.service';
import { ConfirmService } from '../../shared/services/confirm.service';
import { HasUnsavedChanges } from '../../guards/unsaved-changes.guard';
import { formatFileSize } from '../file-size';

interface OnlineBookForm {
  title: string;
  authors: any[];
  category: any;
  subject: any;
  publishers: any[];
  publicationYear: number | null;
  notes: string;
  visibility: BookVisibility;
}

type Phase = 'idle' | 'saving' | 'uploading' | 'confirming';

const NO_IDS: string[] = [];

/**
 * /online/books/new and /online/books/:id/edit (admins). An online book: details without a shelf
 * address, who can see it, and its PDF. Saving stores the details first, then the browser uploads the
 * PDF straight to B2 (progress bar) and the server checks and attaches it. Choosing a new PDF on edit
 * replaces the old file.
 */
@Component({
  selector: 'app-online-book-form',
  templateUrl: './online-book-form.component.html',
  styleUrls: ['./online-book-form.component.css'],
  standalone: false
})
export class OnlineBookFormComponent implements OnInit, OnDestroy, HasUnsavedChanges {
  readonly maxMb = MAX_PDF_MB;
  isEditMode = false;
  bookId: string | null = null;

  loadingBook = false;
  loadingLists = true;
  listsFailed = false;
  submitted = false;
  phase: Phase = 'idle';
  progress = 0;
  uploadError = '';

  authors: any[] = [];
  categories: any[] = [];
  subjects: any[] = [];
  publishers: any[] = [];
  private categorySubjects = new Map<string, string[]>();

  form: OnlineBookForm = this.emptyForm();
  file: File | null = null;
  fileError = '';
  currentDocument: BookDocument | null = null;

  private snapshot = '';
  private uploadSub?: Subscription;

  readonly createAuthor = (name: string): Observable<any> =>
    this.books.createPerson({ name, type: 'author' }).pipe(tap(p => (this.authors = [...this.authors, p])));
  readonly createPublisher = (title: string) =>
    this.books.createPublisher({ title }).pipe(tap(p => (this.publishers = [...this.publishers, p])));
  readonly createCategory = (title: string) =>
    this.books.createCategory({ title }).pipe(tap(c => { this.categories = [...this.categories, c]; this.taxonomy.invalidate(); }));
  readonly createSubject = (title: string) =>
    this.books.createSubject({ title }).pipe(tap(s => { this.subjects = [...this.subjects, s]; this.taxonomy.invalidate(); }));

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private location: Location,
    private books: BookService,
    private online: OnlineLibraryService,
    private taxonomy: TaxonomyService,
    private toast: ToastService,
    private dialog: ConfirmService,
    private host: ElementRef<HTMLElement>
  ) {}

  get busy(): boolean { return this.phase !== 'idle'; }
  get titleMissing(): boolean { return !this.form.title?.trim(); }
  get categoryMissing(): boolean { return !this.form.category; }
  get isDirty(): boolean { return this.snapshot !== this.serialize(); }
  get fileSize(): string { return this.file ? formatFileSize(this.file.size) : ''; }
  get currentFileSize(): string { return this.currentDocument?.sizeBytes ? formatFileSize(this.currentDocument.sizeBytes) : ''; }

  /** Subjects of the chosen section (the same array instance between checks). */
  get subjectIdsForCategory(): string[] {
    const id = this.form.category?._id;
    return (id && this.categorySubjects.get(String(id))) || NO_IDS;
  }

  ngOnInit(): void {
    this.bookId = this.route.snapshot.paramMap.get('id');
    this.isEditMode = !!this.bookId;
    this.loadLists();
    if (this.bookId) this.loadBook(this.bookId);
    else this.takeSnapshot();
  }

  ngOnDestroy(): void {
    this.uploadSub?.unsubscribe();
  }

  loadLists(): void {
    this.loadingLists = true;
    this.listsFailed = false;
    forkJoin([
      this.books.getPeopleByType('author'),
      this.books.getCategories(),
      this.books.getSubjects(),
      this.books.getPublishers()
    ]).subscribe({
      next: ([authors, categories, subjects, publishers]) => {
        this.authors = authors || [];
        this.categories = categories || [];
        this.categorySubjects = new Map(this.categories.map((c: any) =>
          [String(c._id), (c.subjects || []).map((s: any) => String(s?._id ?? s))]));
        this.subjects = Array.isArray(subjects) ? subjects : ((subjects as any)?.subjects ?? []);
        this.publishers = publishers || [];
        this.loadingLists = false;
      },
      error: () => {
        this.loadingLists = false;
        this.listsFailed = true;
      }
    });
  }

  private loadBook(id: string): void {
    this.loadingBook = true;
    this.online.get(id).subscribe({
      next: book => {
        this.form = {
          title: book.title || '',
          authors: book.authors || [],
          category: book.category?._id ? book.category : null,
          subject: book.subject?._id ? book.subject : null,
          publishers: book.publishers || [],
          publicationYear: book.publicationYear ?? null,
          notes: book.notes || '',
          visibility: book.visibility || 'public'
        };
        this.currentDocument = book.hasDocument ? (book.document || {}) : null;
        this.loadingBook = false;
        this.takeSnapshot();
      },
      error: err => {
        this.loadingBook = false;
        this.toast.apiError(err, err?.status === 404 ? 'لم نجد هذا الكتاب.' : 'تعذّر تحميل الكتاب.');
        this.router.navigate(['/online']);
      }
    });
  }

  // ---------- file ----------

  async onFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    this.fileError = '';
    this.uploadError = '';
    this.file = null;
    if (!file) return;

    const looksPdf = /\.pdf$/i.test(file.name) && (!file.type || file.type === 'application/pdf');
    if (!looksPdf) {
      this.fileError = 'اختر ملف PDF. ملفات Word وغيرها يجب حفظها بصيغة PDF أولاً (ملف ← حفظ باسم ← PDF).';
    } else if (file.size > MAX_PDF_MB * 1024 * 1024) {
      this.fileError = `حجم الملف ${formatFileSize(file.size)}، والحد الأقصى ${MAX_PDF_MB} م.ب.`;
    } else if (file.size < 5 || (await file.slice(0, 5).text()) !== '%PDF-') {
      this.fileError = 'هذا الملف ليس PDF صالحاً.';
    }
    if (this.fileError) {
      input.value = '';
      return;
    }
    this.file = file;
  }

  clearFile(input: HTMLInputElement): void {
    this.file = null;
    this.fileError = '';
    input.value = '';
  }

  // ---------- save ----------

  save(): void {
    if (this.busy) return;
    this.submitted = true;
    if (this.titleMissing || this.categoryMissing || this.fileError) {
      this.focusFirstError();
      return;
    }

    const payload = {
      title: this.form.title.trim(),
      authors: this.form.authors,
      category: this.form.category,
      subject: this.form.subject || null,
      publishers: this.form.publishers,
      publicationYear: this.form.publicationYear || null,
      notes: this.form.notes,
      visibility: this.form.visibility
    };

    this.phase = 'saving';
    this.uploadError = '';
    const save$ = this.bookId ? this.online.update(this.bookId, payload) : this.online.create(payload);
    save$.subscribe({
      next: book => {
        if (!this.isEditMode && book._id) {
          // From here on this is the book's edit page: a failed upload can be retried without a duplicate.
          this.bookId = book._id;
          this.isEditMode = true;
          this.location.replaceState(`/online/books/${book._id}/edit`);
        }
        this.takeSnapshot();
        if (this.file && book._id) this.upload(book._id, this.file);
        else this.finish(book, 'تم حفظ الكتاب');
      },
      error: err => {
        this.phase = 'idle';
        this.toast.apiError(err, 'تعذّر حفظ الكتاب. حاول مرة أخرى.');
      }
    });
  }

  private upload(bookId: string, file: File): void {
    this.phase = 'uploading';
    this.progress = 0;
    this.uploadSub = this.online.requestUpload(bookId, file).pipe(
      switchMap(ticket => this.online.uploadToStorage(ticket, file).pipe(
        tap(ev => { if (ev.kind === 'progress') this.progress = ev.percent; }),
        filter(ev => ev.kind === 'done'),
        switchMap(() => {
          this.phase = 'confirming';
          return this.online.completeUpload(bookId, ticket.key, file.name);
        })
      ))
    ).subscribe({
      next: book => {
        this.file = null;
        this.finish(book, 'تم حفظ الكتاب ورفع الملف');
      },
      error: err => {
        this.phase = 'idle';
        this.uploadError = this.uploadMessage(err);
        this.toast.error(`حُفظت بيانات الكتاب، لكن ${this.uploadError}`);
      }
    });
  }

  cancelUpload(): void {
    this.uploadSub?.unsubscribe();
    this.phase = 'idle';
    this.toast.info('أُلغي رفع الملف. بيانات الكتاب محفوظة.');
  }

  cancel(): void {
    this.router.navigate(this.bookId ? ['/online/books', this.bookId] : ['/online']);
  }

  private finish(book: Book, message: string): void {
    this.phase = 'idle';
    this.toast.success(message);
    this.takeSnapshot();
    this.router.navigate(['/online/books', book._id]);
  }

  private uploadMessage(err: any): string {
    if (err?.status === 503) return 'تخزين الملفات غير مُعدّ على الخادم بعد.';
    if (err?.status === 400 && err?.error?.error) return `رُفض الملف: ${err.error.error}`;
    if (err?.status === 0) return 'تعذّر الاتصال بخدمة التخزين. تحقق من الاتصال ثم أعد المحاولة.';
    return 'تعذّر رفع الملف. أعد المحاولة.';
  }

  // ---------- leaving ----------

  async canLeave(): Promise<boolean> {
    if (this.phase === 'uploading' || this.phase === 'confirming') {
      const leave = await this.dialog.ask({
        title: 'إيقاف رفع الملف؟',
        message: 'ما زال الملف يُرفع. إذا غادرت الصفحة سيتوقف الرفع (بيانات الكتاب محفوظة).',
        confirmText: 'مغادرة وإيقاف الرفع',
        cancelText: 'البقاء حتى ينتهي',
        tone: 'danger'
      });
      if (leave) this.uploadSub?.unsubscribe();
      return leave;
    }
    if (!this.isDirty) return true;
    return this.dialog.ask({
      title: 'تجاهل التغييرات؟',
      message: 'لم تُحفظ التغييرات على هذا الكتاب بعد. إذا غادرت الصفحة ستضيع.',
      confirmText: 'مغادرة دون حفظ',
      cancelText: 'البقاء في الصفحة',
      tone: 'danger'
    });
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.isDirty || this.busy) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  private takeSnapshot(): void {
    this.snapshot = this.serialize();
  }

  private serialize(): string {
    const ids = (list: any[]) => (list || []).map(x => x?._id || x?.name || x?.title);
    const f = this.form;
    return JSON.stringify([
      f.title, ids(f.authors), f.category?._id, f.subject?._id, ids(f.publishers), f.publicationYear || null,
      f.notes, f.visibility, this.file ? `${this.file.name}:${this.file.size}` : null
    ]);
  }

  private focusFirstError(): void {
    setTimeout(() => {
      const el = this.host.nativeElement.querySelector<HTMLElement>('.is-invalid, [aria-invalid="true"], .picker-invalid input');
      el?.focus();
    });
  }

  private emptyForm(): OnlineBookForm {
    return {
      title: '', authors: [], category: null, subject: null, publishers: [], publicationYear: null,
      notes: '', visibility: 'online_only'
    };
  }
}
