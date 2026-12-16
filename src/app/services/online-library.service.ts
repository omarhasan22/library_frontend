import { Injectable } from '@angular/core';
import { HttpClient, HttpEventType, HttpParams } from '@angular/common/http';
import { Observable, filter, map } from 'rxjs';
import { Book, BookVisibility } from '../models/book.model';
import { BookPage } from './book.service';
import { environment } from '../../environments/environment';

/** Largest PDF the form accepts. The server enforces its own limit (PDF_MAX_MB); keep them equal. */
export const MAX_PDF_MB = 1024;

export interface OnlineListArgs {
  /** Free text over every field. */
  q?: string;
  categoryId?: string;
  subjectId?: string;
  authorId?: string;
  visibility?: BookVisibility | '';
  sort?: '' | 'recent';
}

export interface DocumentLink { url: string; expiresAt: string; }

export interface UploadTicket {
  uploadUrl: string;
  key: string;
  headers: Record<string, string>;
  expiresIn: number;
  maxBytes: number;
}

/** Progress of a direct upload to B2: percent until done, then the confirmed book. */
export type UploadProgress = { kind: 'progress'; percent: number } | { kind: 'done' };

/**
 * The online library API (/online/books…, /books/:id/document).
 * PDFs never pass through our server: the browser uploads to a signed B2 URL and reads from one.
 */
@Injectable({ providedIn: 'root' })
export class OnlineLibraryService {
  private readonly api = environment.apiUrl;

  constructor(private http: HttpClient) {}

  /** Books with a document (public and online_only). Filters map onto the API's "advanced" rows. */
  list(args: OnlineListArgs, page: number, limit: number): Observable<BookPage> {
    const rows: { field: string; value: string }[] = [];
    if (args.q?.trim()) rows.push({ field: 'all', value: args.q.trim() });
    if (args.categoryId) rows.push({ field: 'categoryId', value: args.categoryId });
    if (args.subjectId) rows.push({ field: 'subjectId', value: args.subjectId });
    if (args.authorId) rows.push({ field: 'authorId', value: args.authorId });

    let params = new HttpParams().set('page', page).set('limit', limit);
    if (rows.length) params = params.set('query', 'advanced').set('searchTerm', JSON.stringify(rows));
    if (args.visibility) params = params.set('visibility', args.visibility);
    if (args.sort === 'recent') params = params.set('sort', 'recent');
    return this.http.get<BookPage>(`${this.api}/online/books`, { params });
  }

  get(id: string): Observable<Book> {
    return this.http.get<Book>(`${this.api}/online/books/${id}`);
  }

  create(book: any): Observable<Book> {
    return this.http.post<Book>(`${this.api}/online/books`, book);
  }

  update(id: string, changes: any): Observable<Book> {
    return this.http.put<Book>(`${this.api}/online/books/${id}`, changes);
  }

  setVisibility(id: string, visibility: BookVisibility): Observable<Book> {
    return this.update(id, { visibility });
  }

  delete(id: string): Observable<unknown> {
    return this.http.delete(`${this.api}/online/books/${id}`);
  }

  /** A short-lived signed URL to the book's PDF (public books: anyone; online_only: permission). */
  documentUrl(id: string): Observable<DocumentLink> {
    return this.http.get<DocumentLink>(`${this.api}/books/${id}/document`);
  }

  requestUpload(id: string, file: File): Observable<UploadTicket> {
    return this.http.post<UploadTicket>(`${this.api}/online/books/${id}/document/upload-url`, {
      fileName: file.name, contentType: file.type || 'application/pdf', sizeBytes: file.size
    });
  }

  /** PUT straight to B2 (the interceptor leaves non-API URLs alone, so no token is sent there). */
  uploadToStorage(ticket: UploadTicket, file: File): Observable<UploadProgress> {
    return this.http.put(ticket.uploadUrl, file, {
      headers: ticket.headers, reportProgress: true, observe: 'events', responseType: 'text'
    }).pipe(
      filter(e => e.type === HttpEventType.UploadProgress || e.type === HttpEventType.Response),
      map((e): UploadProgress => e.type === HttpEventType.UploadProgress
        ? { kind: 'progress', percent: e.total ? Math.round((100 * e.loaded) / e.total) : 0 }
        : { kind: 'done' })
    );
  }

  /** The server checks the uploaded object (size, PDF signature) and attaches it to the book. */
  completeUpload(id: string, key: string, fileName: string): Observable<Book> {
    return this.http.post<Book>(`${this.api}/online/books/${id}/document/complete`, { key, fileName });
  }
}
