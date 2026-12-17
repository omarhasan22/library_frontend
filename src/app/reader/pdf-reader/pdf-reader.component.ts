import { Component, ElementRef, HostListener, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { PDFDocumentProxy, PDFDocumentLoadingTask, RenderTask } from 'pdfjs-dist';

import { OnlineLibraryService } from '../../services/online-library.service';
import { BookDocument, volumeLabel } from '../../models/book.model';
import { BookService } from '../../services/book.service';
import { pageTitle } from '../../app-title.strategy';

type ReaderState = 'loading' | 'ready' | 'not-found' | 'storage-off' | 'error';

const MIN_SCALE = 0.4;
const MAX_SCALE = 4;
/** After a failure, fetch a fresh signed URL at most this often (it expires after ~10 minutes). */
const REOPEN_COOLDOWN_MS = 20_000;

type PdfJs = typeof import('pdfjs-dist');
const assetUrl = (path: string) => new URL(path, document.baseURI).href;
let pdfjsPromise: Promise<PdfJs> | null = null;

/** pdf.js is loaded on first use only, so it never weighs on the rest of the site. */
function loadPdfJs(): Promise<PdfJs> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then(pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = assetUrl('assets/pdfjs/pdf.worker.min.mjs');
      return pdfjs;
    }).catch(err => {
      pdfjsPromise = null;
      throw err;
    });
  }
  return pdfjsPromise;
}

/** A page number that open() clamps to the volume's last page (used when stepping back a volume). */
const LAST_PAGE = Number.MAX_SAFE_INTEGER;

interface VolumeOption { n: number; label: string; }

/**
 * Reads a book's PDF in the page, one page at a time (canvas), right-to-left controls.
 * A book in several volumes (PDFs) opens volume ?v=n (default 1), with a volume picker; "next" on the
 * last page continues into the next volume, "previous" on page 1 goes back to the previous one.
 * The PDF comes from a short-lived signed B2 URL (GET /books/:id/document). pdf.js fetches only the
 * byte ranges it needs, so a large book opens quickly; when the URL expires mid-reading, the next
 * failed fetch gets a fresh URL and reopens the document at the same page.
 */
@Component({
  selector: 'app-pdf-reader',
  templateUrl: './pdf-reader.component.html',
  styleUrls: ['./pdf-reader.component.css'],
  standalone: false
})
export class PdfReaderComponent implements OnInit, OnDestroy {
  @ViewChild('stage') stageRef?: ElementRef<HTMLElement>;
  @ViewChild('canvas') canvasRef?: ElementRef<HTMLCanvasElement>;

  state: ReaderState = 'loading';
  rendering = false;
  bookId = '';
  bookTitle = '';
  isOnline = false;
  /** The open volume (1-based) and how many the book has. */
  volume = 1;
  volumeCount = 1;
  volumeOptions: VolumeOption[] = [];
  private documents: BookDocument[] = [];
  page = 1;
  pageInput = 1;
  pageCount = 0;
  /** 'fit' = page width fits the screen; otherwise a fixed scale. */
  zoom: number | 'fit' = 'fit';
  scale = 1;

  private doc: PDFDocumentProxy | null = null;
  private loadingTask: PDFDocumentLoadingTask | null = null;
  private renderTask: RenderTask | null = null;
  private lastReopen = 0;
  private destroyed = false;
  private resizeTimer: any;

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private online: OnlineLibraryService,
    private books: BookService,
    private title: Title,
    private zone: NgZone
  ) {}

  get backLink(): any[] {
    return this.isOnline ? ['/online/books', this.bookId] : ['/books', this.bookId];
  }

  get hasVolumes(): boolean {
    return this.volumeCount > 1;
  }

  get volumeName(): string {
    return volumeLabel(this.documents[this.volume - 1], this.volume);
  }

  get hasNextVolume(): boolean { return this.volume < this.volumeCount; }
  get hasPrevVolume(): boolean { return this.volume > 1; }

  /** Moving forward is possible: another page, or (on the last page) the next volume. */
  get canNext(): boolean { return this.page < this.pageCount || this.hasNextVolume; }
  get canPrev(): boolean { return this.page > 1 || this.hasPrevVolume; }

  get nextLabel(): string {
    return this.page >= this.pageCount && this.hasNextVolume ? 'الجزء التالي' : 'الصفحة التالية';
  }

  get prevLabel(): string {
    return this.page <= 1 && this.hasPrevVolume ? 'الجزء السابق' : 'الصفحة السابقة';
  }

  get zoomPercent(): number {
    return Math.round(this.scale * 100);
  }

  ngOnInit(): void {
    this.bookId = this.route.snapshot.pathFromRoot.map(r => r.paramMap.get('id')).filter(Boolean).pop() || '';
    this.isOnline = this.router.url.startsWith('/online');
    this.volume = Math.max(1, parseInt(this.route.snapshot.queryParamMap.get('v') || '1', 10) || 1);
    this.loadTitle();
    this.open(1);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearTimeout(this.resizeTimer);
    this.closeDocument();
  }

  // ---------- opening ----------

  async open(startPage: number): Promise<void> {
    this.state = 'loading';
    this.closeDocument();
    const volume = this.volume;
    try {
      const [link, pdfjs] = await Promise.all([firstValueFrom(this.online.documentUrl(this.bookId, volume)), loadPdfJs()]);
      // The reader switched to another volume while this one was opening: that call owns the state.
      if (this.destroyed || volume !== this.volume) return;
      if (link.volumeCount) this.setVolumeCount(link.volumeCount);
      this.loadingTask = pdfjs.getDocument({
        url: link.url,
        // Fetch only the parts being read (range requests), not the whole file in the background.
        disableAutoFetch: true,
        disableStream: true,
        rangeChunkSize: 512 * 1024,
        isEvalSupported: false,
        // Fonts a PDF names but doesn't embed (common in older scans), and character maps for CID fonts
        // (Arabic/CJK); fetched from our assets only when a document needs them.
        standardFontDataUrl: assetUrl('assets/pdfjs/standard_fonts/'),
        cMapUrl: assetUrl('assets/pdfjs/cmaps/'),
        cMapPacked: true
      });
      const doc = await this.loadingTask.promise;
      if (this.destroyed || volume !== this.volume) {
        doc.destroy();
        return;
      }
      this.doc = doc;
      this.pageCount = doc.numPages;
      this.page = this.pageInput = Math.min(Math.max(1, startPage), this.pageCount);
      this.state = 'ready';
      setTimeout(() => this.render());
    } catch (err: any) {
      // Destroyed, or a newer open() (another volume) replaced this one: not this call's error to show.
      if (this.destroyed || volume !== this.volume) return;
      this.state = err?.status === 404 ? 'not-found' : err?.status === 503 ? 'storage-off' : 'error';
    }
  }

  retry(): void {
    this.open(this.page);
  }

  private closeDocument(): void {
    this.renderTask?.cancel();
    this.renderTask = null;
    this.loadingTask?.destroy();
    this.loadingTask = null;
    this.doc = null;
  }

  private loadTitle(): void {
    const book$ = this.isOnline ? this.online.get(this.bookId) : this.books.getBookById(this.bookId);
    book$.subscribe({
      next: book => {
        this.bookTitle = book?.title || '';
        this.documents = book?.documents || [];
        if (this.documents.length) this.setVolumeCount(this.documents.length);
        this.updateTitle();
      },
      error: () => { /* the reader works without the title */ }
    });
  }

  // ---------- volumes ----------

  /** Opens volume n at `startPage` (page 1 by default) and records it in the URL without a history entry. */
  openVolume(n: number, startPage = 1): void {
    const target = Math.min(Math.max(1, Math.round(n) || 1), this.volumeCount);
    if (target === this.volume && this.state === 'ready') return;
    this.volume = target;
    this.updateTitle();
    // replaceUrl: Back leaves the reader instead of stepping through the volumes read.
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { v: target === 1 ? null : target },
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
    this.stageRef?.nativeElement.scrollTo({ top: 0 });
    this.open(startPage);
  }

  onVolumePicked(value: string | number): void {
    this.openVolume(Number(value));
  }

  private setVolumeCount(count: number): void {
    this.volumeCount = Math.max(1, count, this.volume);
    this.volumeOptions = Array.from({ length: this.volumeCount }, (_, i) => ({
      n: i + 1,
      label: volumeLabel(this.documents[i], i + 1)
    }));
  }

  private updateTitle(): void {
    if (!this.bookTitle) return;
    const name = this.hasVolumes ? ` (${this.volumeName})` : '';
    this.title.setTitle(pageTitle(`قراءة: ${this.bookTitle}${name}`));
  }

  // ---------- rendering ----------

  async render(): Promise<void> {
    const doc = this.doc;
    const canvas = this.canvasRef?.nativeElement;
    const stage = this.stageRef?.nativeElement;
    if (!doc || !canvas || !stage) return;

    this.rendering = true;
    this.renderTask?.cancel();
    try {
      const pdfPage = await doc.getPage(this.page);
      const base = pdfPage.getViewport({ scale: 1 });
      const available = Math.max(200, stage.clientWidth - 24);
      this.scale = this.zoom === 'fit' ? Math.min(available / base.width, MAX_SCALE) : this.zoom;
      const viewport = pdfPage.getViewport({ scale: this.scale });

      // Sharp on high-density screens: draw at device pixels, display at CSS pixels.
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;

      const task = pdfPage.render({
        canvasContext: canvas.getContext('2d')!,
        viewport,
        transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined
      });
      this.renderTask = task;
      await this.zone.runOutsideAngular(() => task.promise);
      this.rendering = false;

      // Warm up the next page while the reader reads this one.
      if (this.page < this.pageCount) doc.getPage(this.page + 1).catch(() => {});
    } catch (err: any) {
      if (err?.name === 'RenderingCancelledException') return;
      this.rendering = false;
      // Most likely the signed URL expired while reading: get a new one and continue at this page.
      if (Date.now() - this.lastReopen > REOPEN_COOLDOWN_MS) {
        this.lastReopen = Date.now();
        this.open(this.page);
      } else {
        this.state = 'error';
      }
    }
  }

  // ---------- navigation ----------

  goTo(page: number): void {
    if (!this.doc) return;
    const target = Math.min(Math.max(1, Math.round(page) || 1), this.pageCount);
    this.pageInput = target;
    if (target === this.page) return;
    this.page = target;
    this.stageRef?.nativeElement.scrollTo({ top: 0 });
    this.render();
  }

  next(): void {
    if (this.page >= this.pageCount && this.hasNextVolume) this.openVolume(this.volume + 1);
    else this.goTo(this.page + 1);
  }

  prev(): void {
    // Back from page 1 of a volume continues at the last page of the previous one.
    if (this.page <= 1 && this.hasPrevVolume) this.openVolume(this.volume - 1, LAST_PAGE);
    else this.goTo(this.page - 1);
  }

  zoomIn(): void { this.setZoom(this.scale * 1.25); }
  zoomOut(): void { this.setZoom(this.scale / 1.25); }

  fitWidth(): void {
    this.zoom = 'fit';
    this.render();
  }

  /** A new tab with the browser's own viewer (also how to download or print). */
  openInNewTab(): void {
    const tab = window.open('', '_blank');
    this.online.documentUrl(this.bookId, this.volume).subscribe({
      next: link => {
        if (tab) {
          tab.opener = null;
          tab.location.href = link.url;
        } else {
          window.location.href = link.url;
        }
      },
      error: () => tab?.close()
    });
  }

  @HostListener('document:keydown', ['$event'])
  onKey(event: KeyboardEvent): void {
    if (this.state !== 'ready') return;
    const target = event.target as HTMLElement;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    // Right-to-left: the left arrow moves forward, like turning the page of an Arabic book.
    if (event.key === 'ArrowLeft' || event.key === 'PageDown') { this.next(); event.preventDefault(); }
    else if (event.key === 'ArrowRight' || event.key === 'PageUp') { this.prev(); event.preventDefault(); }
    else if (event.key === 'Home') { this.goTo(1); event.preventDefault(); }
    else if (event.key === 'End') { this.goTo(this.pageCount); event.preventDefault(); }
  }

  @HostListener('window:resize')
  onResize(): void {
    if (this.zoom !== 'fit' || this.state !== 'ready') return;
    clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => this.render(), 150);
  }

  private setZoom(scale: number): void {
    this.zoom = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(scale * 100) / 100));
    this.render();
  }
}
