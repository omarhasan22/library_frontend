// src/app/app.module.ts
import { NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';

import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { RegisterComponent } from './register/register.component';
import { LoginComponent } from './login/login.component';
import { HomeComponent } from './home/home.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { AuthInterceptor } from './interceptors/auth.interceptor';
import { BookListComponent } from './components/book-list/book-list.component';
import { BookDetailComponent } from './components/book-detail/book-detail.component';
import { AddBookComponent } from './components/add-book/add-book.component';
import { AuthService } from './services/auth.service';
import { NavbarComponent } from './navbar/navbar.component';
import { CategoriesComponent } from './components/categories/categories.component';
import { AdminBorrowsComponent } from './components/admin-borrows/admin-borrows.component';
import { UserBorrowsComponent } from './components/user-borrows/user-borrows.component';
import { UserProfileComponent } from './components/user-profile/user-profile.component';
import { ExportsComponent } from './components/exports/exports.component';
import { AuthorDashboardComponent } from './components/author-dashboard/author-dashboard.component';
import { PublisherDashboardComponent } from './components/publisher-dashboard/publisher-dashboard.component';
import { BulkUpdateComponent } from './components/bulk-update/bulk-update.component';
import { CommonModule } from '@angular/common';
import { TitleStrategy } from '@angular/router';
import { SharedModule } from './shared/shared.module';
import { NotFoundComponent } from './pages/not-found/not-found.component';
import { AppTitleStrategy } from './app-title.strategy';
import { DisplayStageComponent } from './components/display/display-stage.component';
import { DisplayEmblemComponent } from './components/display/display-emblem.component';
import { DisplaySlideComponent } from './components/display/display-slide/display-slide.component';
import { DisplayScreenComponent } from './components/display/display-screen/display-screen.component';
import { DisplayAdminComponent } from './components/display/display-admin/display-admin.component';
import { AdminUsersComponent } from './components/admin-users/admin-users.component';


@NgModule({
    declarations: [
        AppComponent,
        RegisterComponent,
        LoginComponent,
        HomeComponent,
        BookDetailComponent,
        BookListComponent,
        AddBookComponent,
        NavbarComponent,
        CategoriesComponent,
        AdminBorrowsComponent,
        UserBorrowsComponent,
        UserProfileComponent,
        ExportsComponent,
        AuthorDashboardComponent,
        PublisherDashboardComponent,
        BulkUpdateComponent,
        DisplayStageComponent,
        DisplayEmblemComponent,
        DisplaySlideComponent,
        DisplayScreenComponent,
        DisplayAdminComponent,
        AdminUsersComponent,
        NotFoundComponent
    ],
    bootstrap: [AppComponent], imports: [BrowserModule,
        AppRoutingModule,
        FormsModule,
        CommonModule,
        ReactiveFormsModule,
        SharedModule], providers: [
            { provide: TitleStrategy, useClass: AppTitleStrategy },
            {
                provide: HTTP_INTERCEPTORS,
                useClass: AuthInterceptor,
                multi: true
            },
            AuthService,
            provideHttpClient(withInterceptorsFromDi())
        ]
})
export class AppModule { }
