import { Component, Input } from '@angular/core';
import { Book } from '../models/book.model';
import { environment } from '../../environments/environment';

/**
 * A book's cover: the uploaded image when there is one (served by the API under /assets), otherwise a
 * typographic cover with the title, so a grid of books without images still reads as a shelf.
 */
@Component({
  selector: 'app-book-cover',
  standalone: false,
  template: `
    <div class="cover" [class.cover--lg]="size === 'lg'" [style.--cover-hue]="hue">
      <img *ngIf="src && !failed; else placeholder" [src]="src" alt="" loading="lazy" (error)="failed = true">
      <ng-template #placeholder>
        <div class="cover__ph" aria-hidden="true">
          <i class="fas fa-book-quran cover__icon"></i>
          <span class="cover__title">{{ book?.title }}</span>
          <span *ngIf="author" class="cover__author">{{ author }}</span>
        </div>
      </ng-template>
    </div>
  `,
  styles: [`
    .cover { aspect-ratio: 2 / 3; width: 100%; border-radius: 8px; overflow: hidden; background: var(--surface-sunken); box-shadow: inset 0 0 0 1px rgba(0,0,0,.06); }
    .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cover__ph {
      height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
      padding: 14px 12px; text-align: center; color: #fff;
      background: linear-gradient(160deg, hsl(var(--cover-hue, 173) 55% 30%), hsl(var(--cover-hue, 173) 60% 20%));
      border-inline-start: 6px solid rgba(0,0,0,.18);
    }
    .cover__icon { font-size: 1.4rem; opacity: .55; }
    .cover__title { font-weight: 600; font-size: var(--fs-sm); line-height: 1.5; display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
    .cover__author { font-size: var(--fs-xs); opacity: .8; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .cover--lg .cover__title { font-size: var(--fs-lg); }
    .cover--lg .cover__icon { font-size: 2rem; }
  `]
})
export class BookCoverComponent {
  @Input() book?: Book | null;
  @Input() size: 'sm' | 'lg' = 'sm';
  failed = false;

  get src(): string | null {
    const url = this.book?.imageUrl;
    if (!url) return null;
    return /^https?:\/\//.test(url) ? url : `${environment.apiUrl}${url.startsWith('/') ? '' : '/'}${url}`;
  }

  get author(): string {
    return (this.book?.authors || []).map(a => a?.name).filter(Boolean).join('، ');
  }

  /** A stable colour per title, in the brand's teal-to-green range. */
  get hue(): number {
    const title = this.book?.title || '';
    let h = 0;
    for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
    return 150 + (h % 60);
  }
}
