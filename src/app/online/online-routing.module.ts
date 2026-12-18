import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { adminGuard } from '../guards/auth.guard';
import { unsavedChangesGuard } from '../guards/unsaved-changes.guard';
import { OnlineShellComponent } from './online-shell/online-shell.component';
import { OnlineCatalogueComponent } from './online-catalogue/online-catalogue.component';
import { OnlineBookDetailComponent } from './online-book-detail/online-book-detail.component';
import { OnlineBookFormComponent } from './online-book-form/online-book-form.component';
import { HomeComponent } from '../home/home.component';
import { CategoriesComponent } from '../components/categories/categories.component';

// /online/… — the online library. The parent route (app-routing) is guarded by onlineGuard;
// creating/editing is admin-only here and on the API. Its home and sections pages are the physical
// library's own pages in online mode (data.scope 'online'): same look, the online books, no shelves.
const routes: Routes = [
  {
    path: '',
    component: OnlineShellComponent,
    children: [
      { path: '', component: HomeComponent, data: { scope: 'online' }, title: 'المكتبة الإلكترونية' },
      { path: 'categories', component: CategoriesComponent, data: { scope: 'online' }, title: 'أقسام المكتبة الإلكترونية' },
      { path: 'books', component: OnlineCatalogueComponent, title: 'كتب المكتبة الإلكترونية' },
      {
        path: 'books/new', component: OnlineBookFormComponent, canActivate: [adminGuard],
        canDeactivate: [unsavedChangesGuard], title: 'إضافة كتاب إلكتروني'
      },
      { path: 'books/:id', component: OnlineBookDetailComponent, title: 'كتاب إلكتروني' },
      {
        path: 'books/:id/edit', component: OnlineBookFormComponent, canActivate: [adminGuard],
        canDeactivate: [unsavedChangesGuard], title: 'تعديل كتاب إلكتروني'
      },
      {
        path: 'books/:id/read', title: 'قراءة الكتاب',
        loadChildren: () => import('../reader/reader.module').then(m => m.ReaderModule)
      }
    ]
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class OnlineRoutingModule {}
