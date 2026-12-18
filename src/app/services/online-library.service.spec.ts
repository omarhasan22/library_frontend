import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { OnlineLibraryService } from './online-library.service';
import { environment } from 'src/environments/environment';

describe('OnlineLibraryService', () => {
  let service: OnlineLibraryService;
  let backend: HttpTestingController;
  const listUrl = `${environment.apiUrl}/online/books`;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(OnlineLibraryService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('lists the online library with the chosen visibility', () => {
    service.list({ visibility: 'online_only' }, 1, 24).subscribe();
    const req = backend.expectOne(r => r.url === listUrl);
    expect(req.request.params.get('visibility')).toBe('online_only');
    expect(req.request.params.has('documents')).toBeFalse();
    req.flush({ books: [] });
  });

  // "All" (books with and without a PDF): no visibility, no documents filter.
  it('lists every book for "all", with the page', () => {
    service.list({ visibility: '' }, 2, 24).subscribe();
    const req = backend.expectOne(r => r.url === listUrl);
    expect(req.request.params.has('visibility')).toBeFalse();
    expect(req.request.params.has('documents')).toBeFalse();
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ books: [] });
  });

  it('requests a chosen volume of a document', () => {
    service.documentUrl('abc', 3).subscribe();
    const req = backend.expectOne(r => r.url === `${environment.apiUrl}/books/abc/document`);
    expect(req.request.params.get('v')).toBe('3');
    req.flush({ url: 'x', expiresAt: '' });
  });
});
