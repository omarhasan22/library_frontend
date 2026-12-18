import { Component, ElementRef, HostListener, OnDestroy, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { Observable, Subscription, firstValueFrom, forkJoin } from 'rxjs';
import { filter, switchMap, tap } from 'rxjs/operators';

import { Book, BookVisibility } from '../../models/book.model';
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

/** saving = the details; syncing = removing/reordering volumes; uploading = sending PDFs to B2. */
type Phase = 'idle' | 'saving' | 'syncing' | 'uploading';

type UploadState = 'waiting' | 'uploading' | 'confirming' | 'done' | 'failed';

/** A PDF picked on this page: a new volume, or the replacement for an existing one. */
interface UploadRow {
  file: File;
  /** New volumes only: the label sent with the upload ('' = "الجزء n"). */
  label: string;
  state: UploadState;
  progress: number;
  error: string;
}

/** A volume already stored, as edited on this page (applied on save). */
interface VolumeRow {
  /** Its number on the server (1-based); kept in step as removals and reorders are applied. */
  from: number;
  label: string;
  /** The label on the server, to detect edits. */
  savedLabel: string;
  fileName: string;
  sizeBytes?: number;
  pageCount?: number;
  /** Marked for removal: deleted (with its file) on save, can be undone until then. */
  removed: boolean;
  replacement: UploadRow | null;
}

const NO_IDS: string[] = [];
/** Rejection used when the admin cancels the upload in progress. */
const CANCELLED = Symbol('cancelled');
/** Natural order for picked files: "الجزء 2" before "الجزء 10". */
const NATURAL = new Intl.Collator('ar', { numeric: true, sensitivity: 'base' });

/**
 * /online/books/new and /online/books/:id/edit (admins). An online book: details without a shelf
 * address, who can see it, and its PDFs (one, or several volumes). Saving stores the details first, then
 * applies the volume changes in an order where each step keeps the others' numbers valid:
 *   1. removed volumes (highest number first), 2. new order and labels, 3. replaced files,
 *   4. new volumes, appended one at a time.
 * Each PDF goes straight from the browser to B2 (progress per file) and the server checks and attaches it.
 * A failed upload stops the run; pressing "save" again retries what is left (finished steps are not redone).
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
  uploadError = '';
  /** The upload in progress (for the status line and cancel). */
  current: UploadRow | null = null;

  authors: any[] = [];
  categories: any[] = [];
  subjects: any[] = [];
  publishers: any[] = [];
  private categorySubjects = new Map<string, string[]>();

  form: OnlineBookForm = this.emptyForm();
  /** Stored volumes (edit mode) and newly picked PDFs, in reading order. */
  volumes: VolumeRow[] = [];
  newFiles: UploadRow[] = [];
  /** Picked files that were refused (not a PDF, too large…), one message each. */
  fileErrors: string[] = [];

  private snapshot = '';
  private uploadSub?: Subscription;
  private cancelCurrent?: () => void;

  readonly createAuthor = (name: string): Observable<any> =>
    this.books.createPerson({ name, type: 'author' }).pipe(tap(p => (this.authors = [...this.authors, p])));
  readonly createPublisher = (title: string) =>
    this.books.createPublisher({ title }).pipe(tap(p => (this.publishers = [...this.publishers, p])));
  // Online books use the online library's own categories and subjects (D6): created with scope 'online'.
  readonly createCategory = (title: string) =>
    this.books.createCategory({ title }, 'online').pipe(tap(c => { this.categories = [...this.categories, c]; this.taxonomy.invalidate('online'); }));
  readonly createSubject = (title: string) =>
    this.books.createSubject({ title }, 'online').pipe(tap(s => { this.subjects = [...this.subjects, s]; this.taxonomy.invalidate('online'); }));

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
  get keptVolumes(): VolumeRow[] { return this.volumes.filter(v => !v.removed); }
  /** Volumes the book will have after saving (for the "الجزء n" placeholders of new files). */
  get volumeTotal(): number { return this.keptVolumes.length + this.newFiles.length; }
  /** Something to upload or retry (a picked file not attached yet). */
  get hasPendingFiles(): boolean {
    return this.newFiles.some(r => r.state !== 'done') || this.volumes.some(v => v.replacement && v.replacement.state !== 'done');
  }
  get hasFailedFiles(): boolean {
    return this.newFiles.some(r => r.state === 'failed') || this.volumes.some(v => v.replacement?.state === 'failed');
  }

  size(bytes?: number): string { return bytes ? formatFileSize(bytes) : ''; }

  /** A stored volume's number after saving (removed volumes don't count). */
  numberOf(row: VolumeRow): number {
    return this.keptVolumes.indexOf(row) + 1;
  }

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
      this.books.getCategories('online'),
      this.books.getSubjects('online'),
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
        this.setVolumes(book);
        this.loadingBook = false;
        this.takeSnapshot();
      },
      error: err => {
        this.loadingBook = false;
        this.toast.apiError(err, err?.status === 404 ? 'لم نجد هذا الكتاب.' : 'تعذّر تحميل الكتاب.');
        this.router.navigate(['/online/books']);
      }
    });
  }

  // ---------- files ----------

  /** Several PDFs at once become new volumes, in natural name order, labelled from the file name. */
  async onFilesPicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = ''; // the same file can be picked again after removing it
    this.fileErrors = [];
    this.uploadError = '';
    const ok: File[] = [];
    for (const file of files) {
      const error = await this.checkPdf(file);
      if (error) this.fileErrors.push(`${file.name}: ${error}`);
      else ok.push(file);
    }
    ok.sort((a, b) => NATURAL.compare(a.name, b.name));
    this.newFiles = [...this.newFiles, ...ok.map(file => this.uploadRow(file, file.name.replace(/\.pdf$/i, '').trim()))];
  }

  /** A new file for a stored volume; uploaded on save in place of the old one. */
  async onReplacementPicked(row: VolumeRow, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.fileErrors = [];
    const error = await this.checkPdf(file);
    if (error) {
      this.fileErrors = [`${file.name}: ${error}`];
      return;
    }
    row.replacement = this.uploadRow(file, '');
  }

  clearReplacement(row: VolumeRow): void {
    row.replacement = null;
  }

  toggleRemoved(row: VolumeRow): void {
    row.removed = !row.removed;
    if (row.removed) row.replacement = null;
  }

  removeNewFile(row: UploadRow): void {
    this.newFiles = this.newFiles.filter(r => r !== row);
  }

  /** Moves an item one place up (-1) or down (+1) within its own list. */
  move<T>(list: T[], index: number, delta: -1 | 1): void {
    const to = index + delta;
    if (to < 0 || to >= list.length) return;
    [list[index], list[to]] = [list[to], list[index]];
  }

  private async checkPdf(file: File): Promise<string> {
    const looksPdf = /\.pdf$/i.test(file.name) && (!file.type || file.type === 'application/pdf');
    if (!looksPdf) return 'اختر ملف PDF. ملفات Word وغيرها يجب حفظها بصيغة PDF أولاً (ملف ← حفظ باسم ← PDF).';
    if (file.size > MAX_PDF_MB * 1024 * 1024) return `حجم الملف ${formatFileSize(file.size)}، والحد الأقصى ${MAX_PDF_MB} م.ب.`;
    if (file.size < 5 || (await file.slice(0, 5).text()) !== '%PDF-') return 'هذا الملف ليس PDF صالحاً.';
    return '';
  }

  private uploadRow(file: File, label: string): UploadRow {
    return { file, label, state: 'waiting', progress: 0, error: '' };
  }

  private setVolumes(book: Book): void {
    this.volumes = (book.documents || []).map((d, i) => ({
      from: i + 1,
      label: d.label || '',
      savedLabel: d.label || '',
      fileName: d.fileName || '',
      sizeBytes: d.sizeBytes,
      pageCount: d.pageCount,
      removed: false,
      replacement: null
    }));
  }

  // ---------- save ----------

  save(): void {
    if (this.busy) return;
    this.submitted = true;
    if (this.titleMissing || this.categoryMissing) {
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
        if (book._id) this.applyVolumeChanges(book._id, book);
      },
      error: err => {
        this.phase = 'idle';
        this.toast.apiError(err, 'تعذّر حفظ الكتاب. حاول مرة أخرى.');
      }
    });
  }

  /** Steps 1–4 of the class comment. Each finished step updates the local state, so a retry skips it. */
  private async applyVolumeChanges(bookId: string, saved: Book): Promise<void> {
    let book = saved;
    const uploads = this.hasPendingFiles;
    try {
      // 1. Removals, highest number first: removing n only shifts the volumes after n.
      for (const row of this.volumes.filter(v => v.removed).sort((a, b) => b.from - a.from)) {
        this.phase = 'syncing';
        book = await firstValueFrom(this.online.removeVolume(bookId, row.from));
        for (const other of this.volumes) if (other.from > row.from) other.from--;
        this.volumes = this.volumes.filter(v => v !== row);
      }

      // 2. Order and labels, in one call (it must list every stored volume).
      const reordered = this.volumes.some((v, i) => v.from !== i + 1);
      const relabelled = this.volumes.some(v => v.label.trim() !== v.savedLabel);
      if (reordered || relabelled) {
        this.phase = 'syncing';
        book = await firstValueFrom(this.online.reorderVolumes(bookId,
          this.volumes.map(v => ({ from: v.from, label: v.label.trim() }))));
        this.volumes.forEach((v, i) => { v.from = i + 1; v.label = v.label.trim(); v.savedLabel = v.label; });
      }

      // 3. Replaced files.
      for (const row of this.volumes) {
        const upload = row.replacement;
        if (!upload || upload.state === 'done') continue;
        book = await this.upload(bookId, upload, undefined, row.from);
        row.fileName = upload.file.name;
        row.sizeBytes = upload.file.size;
        row.pageCount = book.documents?.[row.from - 1]?.pageCount;
        row.replacement = null;
      }

      // 4. New volumes, appended in the order shown.
      for (const upload of [...this.newFiles]) {
        book = await this.upload(bookId, upload, upload.label.trim());
        const n = this.volumes.length + 1;
        const doc = book.documents?.[n - 1];
        this.volumes.push({
          from: n, label: upload.label.trim(), savedLabel: doc?.label ?? upload.label.trim(),
          fileName: upload.file.name, sizeBytes: upload.file.size, pageCount: doc?.pageCount,
          removed: false, replacement: null
        });
        this.newFiles = this.newFiles.filter(r => r !== upload);
      }

      this.finish(book, uploads ? 'تم حفظ الكتاب ورفع الملفات' : 'تم حفظ الكتاب');
    } catch (err: any) {
      this.phase = 'idle';
      this.current = null;
      this.takeSnapshot();
      if (err === CANCELLED) {
        this.toast.info('أُلغي رفع الملف. بيانات الكتاب وما رُفع قبله محفوظة.');
        return;
      }
      this.uploadError = this.uploadMessage(err);
      this.toast.error(`حُفظت بيانات الكتاب، لكن ${this.uploadError}`);
    }
  }

  /**
   * One PDF: signed URL -> PUT to B2 (progress) -> the server checks and attaches it, as a new last
   * volume or in place of volume `replace`. Resolves with the updated book.
   */
  private upload(bookId: string, row: UploadRow, label?: string, replace?: number): Promise<Book> {
    return new Promise<Book>((resolve, reject) => {
      this.phase = 'uploading';
      this.current = row;
      row.state = 'uploading';
      row.progress = 0;
      row.error = '';
      this.uploadSub = this.online.requestUpload(bookId, row.file).pipe(
        switchMap(ticket => this.online.uploadToStorage(ticket, row.file).pipe(
          tap(ev => { if (ev.kind === 'progress') row.progress = ev.percent; }),
          filter(ev => ev.kind === 'done'),
          switchMap(() => {
            row.state = 'confirming';
            return this.online.completeUpload(bookId, ticket.key, row.file.name, label, replace);
          })
        ))
      ).subscribe({
        next: book => {
          row.state = 'done';
          row.progress = 100;
          this.current = null;
          resolve(book);
        },
        error: err => {
          row.state = 'failed';
          row.error = this.uploadMessage(err);
          reject(err);
        }
      });
      // Unsubscribing never calls `error`, so cancel settles the promise itself.
      this.cancelCurrent = () => {
        this.uploadSub?.unsubscribe();
        row.state = 'waiting';
        row.progress = 0;
        reject(CANCELLED);
      };
    });
  }

  cancelUpload(): void {
    this.cancelCurrent?.();
    this.cancelCurrent = undefined;
  }

  cancel(): void {
    this.router.navigate(this.bookId ? ['/online/books', this.bookId] : ['/online/books']);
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
    if (this.phase === 'uploading' || this.phase === 'syncing') {
      const leave = await this.dialog.ask({
        title: 'إيقاف رفع الملفات؟',
        message: 'ما زالت الملفات تُرفع. إذا غادرت الصفحة سيتوقف الرفع (بيانات الكتاب وما رُفع قبله محفوظة).',
        confirmText: 'مغادرة وإيقاف الرفع',
        cancelText: 'البقاء حتى ينتهي',
        tone: 'danger'
      });
      if (leave) this.cancelUpload();
      return leave;
    }
    // Picked PDFs that were not attached yet (a failed or cancelled upload) are unsaved work too.
    if (!this.isDirty && !this.hasPendingFiles) return true;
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
    if (this.isDirty || this.busy || this.hasPendingFiles) {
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
      f.notes, f.visibility,
      this.volumes.map(v => [v.from, v.label.trim(), v.removed, v.replacement ? `${v.replacement.file.name}:${v.replacement.file.size}` : null]),
      this.newFiles.map(r => [`${r.file.name}:${r.file.size}`, r.label.trim()])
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
