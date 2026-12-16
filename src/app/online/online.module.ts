import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { SharedModule } from '../shared/shared.module';
import { OnlineRoutingModule } from './online-routing.module';
import { OnlineShellComponent } from './online-shell/online-shell.component';
import { OnlineCatalogueComponent } from './online-catalogue/online-catalogue.component';
import { OnlineBookDetailComponent } from './online-book-detail/online-book-detail.component';
import { OnlineBookFormComponent } from './online-book-form/online-book-form.component';
import { BookCoverComponent } from './book-cover.component';
import { VisibilityBadgeComponent } from './visibility-badge.component';

/** The online library (lazy-loaded at /online for admins and users with the permission). */
@NgModule({
  declarations: [
    OnlineShellComponent,
    OnlineCatalogueComponent,
    OnlineBookDetailComponent,
    OnlineBookFormComponent,
    BookCoverComponent,
    VisibilityBadgeComponent
  ],
  imports: [CommonModule, FormsModule, SharedModule, OnlineRoutingModule]
})
export class OnlineModule {}
