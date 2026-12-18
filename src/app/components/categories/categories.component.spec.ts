import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { SharedModule } from '../../shared/shared.module';
import { CategoriesComponent } from './categories.component';

// Smoke test: the page builds with its real dependencies (HTTP is mocked, no requests leave the test).
describe('CategoriesComponent', () => {
  let fixture: ComponentFixture<CategoriesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, FormsModule, ReactiveFormsModule, SharedModule],
      declarations: [CategoriesComponent]
    }).compileComponents();
    fixture = TestBed.createComponent(CategoriesComponent);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(fixture.componentInstance).toBeTruthy();
    expect(fixture.componentInstance.mode.isOnline).toBeFalse();
  });
});

// /online/categories: the online tree, "X - Y" opening under "X", ?open=<id> opening that section.
describe('CategoriesComponent (online library)', () => {
  let fixture: ComponentFixture<CategoriesComponent>;
  let http: HttpTestingController;
  const CAT = 'c'.repeat(24);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, FormsModule, ReactiveFormsModule, SharedModule],
      declarations: [CategoriesComponent],
      providers: [{
        provide: ActivatedRoute,
        useValue: { snapshot: { data: { scope: 'online' } }, queryParamMap: of(convertToParamMap({ open: CAT })) }
      }]
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(CategoriesComponent);
  });

  afterEach(() => http.verify());

  it('loads the online tree and opens subjects level by level', fakeAsync(() => {
    fixture.detectChanges();
    http.expectOne(r => r.url.endsWith('/categories') && r.params.get('scope') === 'online').flush([
      { _id: CAT, title: 'القرآن', booksCount: 9, subjects: ['s1', 's2', 's3'], subjectBookCounts: { s1: 1, s2: 5, s3: 3 } }
    ]);
    http.expectOne(r => r.url.endsWith('/subjects') && r.params.get('scope') === 'online').flush([
      { _id: 's1', title: 'علم القراءات' }, { _id: 's2', title: 'علم القراءات - الطيبة' }, { _id: 's3', title: 'تفاسير' }
    ]);
    tick();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    // ?open=<id>: the section is open, with its first level only (the third level is folded).
    const body = el.querySelector<HTMLElement>(`#cat-${CAT}`)!;
    expect(body.hidden).toBeFalse();
    const top = Array.from(body.querySelectorAll(':scope > .subjects > li > .subject-row .subject__title')).map(e => e.textContent!.trim());
    expect(top).toEqual(['علم القراءات', 'تفاسير']);
    const toggle = body.querySelector<HTMLButtonElement>('.subject__toggle')!;
    const children = body.querySelector<HTMLElement>('.subject__children')!;
    expect(children.hidden).toBeTrue();
    // The parent counts its own books and its children's.
    expect(body.querySelector('.subject__count')!.textContent!.trim()).toBe('6');

    toggle.click();
    fixture.detectChanges();
    expect(children.hidden).toBeFalse();
    expect(children.querySelector('.subject__title')!.textContent!.trim()).toBe('الطيبة');
    const link = children.querySelector<HTMLAnchorElement>('a.subject')!;
    expect(link.getAttribute('href')).toContain('/online/books');

    // Searching for a third-level subject shows it, with the path down to it opened.
    fixture.componentInstance.search = 'الطيبة';
    fixture.componentInstance.applySearch();
    fixture.detectChanges();
    expect(fixture.componentInstance.view.length).toBe(1);
    expect(fixture.componentInstance.view[0].shownNodes.map(n => n._id)).toEqual(['s1']);
    expect(el.querySelector<HTMLElement>('.subject__children')!.hidden).toBeFalse();
    tick();
  }));
});
