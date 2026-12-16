import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, HttpClient } from '@angular/common/http';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { AuthInterceptor, isApiRequest } from './auth.interceptor';
import { TokenService } from '../services/token.service';
import { environment } from 'src/environments/environment';

describe('AuthInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [
        AuthInterceptor,
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
        { provide: TokenService, useValue: { getAccessToken: () => 'tok', getRefreshToken: () => null, hasValidSession: () => true } }
      ]
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('should be created', () => {
    expect(TestBed.inject(AuthInterceptor)).toBeTruthy();
  });

  it('sends the token to the API', () => {
    http.get(`${environment.apiUrl}/online/books`).subscribe();
    const req = backend.expectOne(`${environment.apiUrl}/online/books`);
    expect(req.request.headers.get('Authorization')).toBe('Bearer tok');
    req.flush({});
  });

  it('never sends the token to another host (the signed B2 upload URL)', () => {
    const b2 = 'https://bucket.s3.eu-central-003.backblazeb2.com/books/1/x.pdf?X-Amz-Signature=abc';
    http.put(b2, new Blob(['%PDF-'])).subscribe();
    const req = backend.expectOne(b2);
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush('');
  });
});

describe('isApiRequest', () => {
  const api = 'https://api.example.org';
  it('matches the API and its paths only', () => {
    expect(isApiRequest('https://api.example.org/books', api)).toBeTrue();
    expect(isApiRequest('https://api.example.org', api)).toBeTrue();
    expect(isApiRequest('/relative/path', api)).toBeTrue();
    expect(isApiRequest('https://api.example.org.evil.com/books', api)).toBeFalse();
    expect(isApiRequest('https://b2.example.com/x.pdf', api)).toBeFalse();
    expect(isApiRequest('//cdn.example.com/x', api)).toBeFalse();
  });
});
