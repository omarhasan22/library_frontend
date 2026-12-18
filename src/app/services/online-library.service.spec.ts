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

  // D12: the admin view of online-only records that have no PDF yet.
  it('asks for documents=missing (and no visibility) for the no-PDF view', () => {
    service.list({ visibility: 'public', missingDocuments: true }, 2, 24).subscribe();
    const req = backend.expectOne(r => r.url === listUrl);
    expect(req.request.params.get('documents')).toBe('missing');
    expect(req.request.params.has('visibility')).toBeFalse();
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
