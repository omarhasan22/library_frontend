import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export type UserRole = 'superadmin' | 'admin' | 'user';
/** Roles the dashboard can give; a superadmin is only made with the backend script. */
export type AssignableRole = 'admin' | 'user';
/** with: superadmins and anyone granted the online library; without: everyone else. */
export type AccessFilter = '' | 'with' | 'without';

export interface AdminUser {
  _id: string;
  username: string;
  email: string;
  role: UserRole;
  permissions: string[];
}

export interface UsersSummary {
  users: number;
  admins: number;
  superadmins: number;
  withOnlineAccess: number;
}

export interface UserPage {
  users: AdminUser[];
  total: number;
  page: number;
  totalPages: number;
  /** Counts over all users, whatever the search or filter. */
  summary: UsersSummary;
}

export interface UserListQuery {
  search?: string;
  access?: AccessFilter;
  page: number;
  limit?: number;
}

/** Superadmin: users, their roles and their permissions. */
@Injectable({ providedIn: 'root' })
export class UsersService {
  private readonly api = environment.apiUrl;

  constructor(private http: HttpClient) {}

  list({ search = '', access = '', page, limit = 20 }: UserListQuery): Observable<UserPage> {
    let params = new HttpParams().set('page', page).set('limit', limit);
    if (search.trim()) params = params.set('search', search.trim());
    if (access) params = params.set('access', access);
    return this.http.get<UserPage>(`${this.api}/users`, { params });
  }

  setPermissions(id: string, permissions: string[]): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.api}/users/${id}/permissions`, { permissions });
  }

  setRole(id: string, role: AssignableRole): Observable<AdminUser> {
    return this.http.put<AdminUser>(`${this.api}/users/${id}/role`, { role });
  }
}
