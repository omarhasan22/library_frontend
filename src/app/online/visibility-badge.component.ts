import { Component, Input } from '@angular/core';
import { BookVisibility } from '../models/book.model';

/** Who can see a book: عام (public site too) or للمكتبة الإلكترونية فقط (online_only). */
@Component({
  selector: 'app-visibility-badge',
  standalone: false,
  template: `
    <span class="vis-badge" [class.vis-badge--private]="isPrivate">
      <i class="fas" [class.fa-lock]="isPrivate" [class.fa-globe]="!isPrivate" aria-hidden="true"></i>
      {{ isPrivate ? 'للمكتبة الإلكترونية فقط' : 'عام' }}
    </span>
  `,
  styles: [`
    .vis-badge {
      display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 999px;
      font-size: var(--fs-xs); font-weight: 600; line-height: 1.6; white-space: nowrap;
      background: var(--success-50); color: var(--success-700); border: 1px solid var(--success-100);
    }
    .vis-badge--private { background: var(--warning-50); color: var(--warning-700); border-color: var(--warning-100); }
  `]
})
export class VisibilityBadgeComponent {
  @Input() visibility?: BookVisibility | null;
  get isPrivate(): boolean { return this.visibility === 'online_only'; }
}
