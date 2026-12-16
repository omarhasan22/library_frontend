import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AdminUser {
  _id: string;
  username: string;
  email: string;
  role: 'admin' | 'user';
  permissions: string[];
}

export interface UserPage {
  users: AdminUser[];
  total: number;
  page: number;
  totalPages: number;
}

/** Admin: users and their permissions. */
@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly api = environment.apiUrl;

  constructor(private http: HttpClient) {}

  list(search: string, page: number, limit = 20): Observable<UserPage> {
    let params = new HttpParams().set('page', page).set('limit', limit);
    if (search.trim()) params = params.set('search', search.trim());
    return this.http.get<UserPage>(`${this.api}/users`, { params });
  }

  setPermissions(id: string, permissions: string[]): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.api}/users/${id}/permissions`, { permissions });
  }
}
