import { Component } from '@angular/core';

/**
 * Layout of the online library: its own band (so it is always clear which library you are in) above
 * the online pages. Navigation between the two modes lives in the site header (navbar).
 */
@Component({
  selector: 'app-online-shell',
  standalone: false,
  template: `
    <div class="online-band">
      <div class="app-container online-band__inner">
        <i class="fas fa-tablet-screen-button" aria-hidden="true"></i>
        <span class="online-band__name">المكتبة الإلكترونية</span>
        <span class="online-band__hint">الكتب الرقمية وقراءتها في المتصفح</span>
      </div>
    </div>
    <div class="online-layout">
      <router-outlet></router-outlet>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .online-band { background: var(--brand-800); color: #fff; }
    .online-band__inner { display: flex; align-items: center; gap: 10px; min-height: 40px; font-size: var(--fs-sm); }
    .online-band__name { font-weight: 600; }
    .online-band__hint { opacity: .8; }
    @media (max-width: 575.98px) { .online-band__hint { display: none; } }
  `]
})
export class OnlineShellComponent {}
