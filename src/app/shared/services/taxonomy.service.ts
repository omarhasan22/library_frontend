import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, combineLatest, of } from 'rxjs';
import { catchError, map, shareReplay } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { normalizeArabic } from '../utils/arabic';

export interface TaxSubject {
  _id: string;
  title: string;
  /** Books filed under this subject within the parent category (when the API provides counts). */
  booksCount?: number;
}

export interface TaxCategory {
  _id: string;
  title: string;
  booksCount?: number;
  subjects: TaxSubject[];
}

/**
 * Which tree: 'catalogue' = the physical library (every public page), 'online' = the online library's
 * own categories and subjects. The two never share an item (decision D6).
 */
export type TaxonomyScope = 'catalogue' | 'online';

/** Query params for a scope: the catalogue is the API default, so it sends none. */
export function scopeParams(scope: TaxonomyScope): { scope?: string } {
  return scope === 'online' ? { scope: 'online' } : {};
}

export interface Taxonomy {
  categories: TaxCategory[];
  subjects: TaxSubject[];
  /** True when the API returned book counts (new backend). */
  hasCounts: boolean;
}

/**
 * Categories (الأقسام) and subjects (المواضيع), loaded once per session and scope and shared by every
 * page (home tiles, categories page, book filters, legacy-link resolution). Public pages use the
 * catalogue tree; the online library passes scope 'online' (only online-library users may load it).
 */
@Injectable({ providedIn: 'root' })
export class TaxonomyService {
  private readonly api = environment.apiUrl;
  private cache = new Map<TaxonomyScope, Observable<Taxonomy>>();

  constructor(private http: HttpClient) {}

  load(scope: TaxonomyScope = 'catalogue'): Observable<Taxonomy> {
    let cached = this.cache.get(scope);
    if (!cached) {
      const params = scopeParams(scope);
      cached = combineLatest([
        this.http.get<any[]>(`${this.api}/categories`, { params }),
        this.http.get<any>(`${this.api}/subjects`, { params })
      ]).pipe(
        map(([rawCategories, rawSubjects]) => this.build(rawCategories, rawSubjects)),
        shareReplay({ bufferSize: 1, refCount: false }),
        catchError(err => {
          this.cache.delete(scope); // allow a retry after a failure
          throw err;
        })
      );
      this.cache.set(scope, cached);
    }
    return cached;
  }

  /** Forget the cache (after creating/renaming a category or subject); no scope = both trees. */
  invalidate(scope?: TaxonomyScope): void {
    if (scope) this.cache.delete(scope);
    else this.cache.clear();
  }

  /** Finds a category by id or by (normalized) exact title. */
  findCategory(tax: Taxonomy, idOrTitle: string): TaxCategory | undefined {
    return this.findIn(tax.categories, idOrTitle);
  }

  findSubject(tax: Taxonomy, idOrTitle: string): TaxSubject | undefined {
    return this.findIn(tax.subjects, idOrTitle);
  }

  private findIn<T extends { _id: string; title: string }>(list: T[], idOrTitle: string): T | undefined {
    if (!idOrTitle) return undefined;
    const byId = list.find(item => item._id === idOrTitle);
    if (byId) return byId;
    const wanted = normalizeArabic(idOrTitle);
    return list.find(item => normalizeArabic(item.title) === wanted);
  }

  private build(rawCategories: any[], rawSubjects: any): Taxonomy {
    const subjectList: any[] = Array.isArray(rawSubjects) ? rawSubjects : (rawSubjects?.subjects ?? rawSubjects?.data ?? []);
    const subjectsById = new Map<string, TaxSubject>(
      subjectList.map(s => [String(s._id), { _id: String(s._id), title: s.title }])
    );
    const hasCounts = (rawCategories || []).some(c => typeof c.booksCount === 'number');

    const categories: TaxCategory[] = (rawCategories || []).map(c => {
      const counts: Record<string, number> = c.subjectBookCounts || {};
      const ids: string[] = [...new Set<string>((c.subjects || []).map((s: any) => String(s?._id ?? s)))];
      const subjects = ids
        .map(id => subjectsById.get(id))
        .filter((s): s is TaxSubject => !!s)
        .map(s => ({ ...s, booksCount: hasCounts ? counts[s._id] ?? 0 : undefined }))
        // Subjects with books first (by count), then alphabetical.
        .sort((a, b) => (b.booksCount ?? 0) - (a.booksCount ?? 0) || a.title.localeCompare(b.title, 'ar'));
      return { _id: String(c._id), title: c.title, booksCount: hasCounts ? c.booksCount : undefined, subjects };
    });

    const subjects = [...subjectsById.values()].sort((a, b) => a.title.localeCompare(b.title, 'ar'));
    return { categories, subjects, hasCounts };
  }
}

/** A subject with the subjects filed under it (the online library's third level, and deeper). */
export interface SubjectNode extends TaxSubject {
  /** The title without its parent's prefix: "الطيبة" for "علم القراءات - الطيبة" (the full title at the top). */
  shortTitle: string;
  children: SubjectNode[];
  /** Books in this subject and every subject under it (when the API provides counts). */
  totalCount?: number;
}

/** Separator between a subject and its own subject in a combined title (seeding decision D2). */
const LEVEL_SEPARATOR = ' - ';

/**
 * Nests one category's subjects: "X - Y" goes under "X" when X is also a subject of that category, so
 * the online library reads like its folders (category → subcategory → sub-subcategory). A title with
 * " - " whose prefix is not a subject there stays at the top. Order: most books first, then by title.
 */
export function subjectTree(subjects: TaxSubject[]): SubjectNode[] {
  const byTitle = new Map<string, SubjectNode>();
  for (const s of subjects) {
    const title = s.title.trim();
    if (!byTitle.has(title)) byTitle.set(title, { ...s, shortTitle: s.title, children: [] });
  }
  const roots: SubjectNode[] = [];
  for (const [title, node] of byTitle) {
    const parentTitle = longestParentTitle(title, byTitle);
    if (parentTitle) {
      node.shortTitle = title.slice(parentTitle.length + LEVEL_SEPARATOR.length).trim() || title;
      byTitle.get(parentTitle)!.children.push(node);
    } else {
      roots.push(node);
    }
  }
  const total = (n: SubjectNode): number | undefined => {
    const own = n.booksCount;
    const sub = n.children.map(total);
    n.totalCount = own === undefined ? undefined : own + sub.reduce<number>((a, b) => a + (b ?? 0), 0);
    return n.totalCount;
  };
  const sort = (list: SubjectNode[]) => {
    list.sort((a, b) => (b.totalCount ?? 0) - (a.totalCount ?? 0) || a.shortTitle.localeCompare(b.shortTitle, 'ar'));
    list.forEach(n => sort(n.children));
  };
  roots.forEach(total);
  sort(roots);
  return roots;
}

/** The longest "X" such that title is "X - …" and X is another subject in the same list. */
function longestParentTitle(title: string, byTitle: Map<string, unknown>): string | null {
  for (let i = title.lastIndexOf(LEVEL_SEPARATOR); i > 0; i = title.lastIndexOf(LEVEL_SEPARATOR, i - 1)) {
    const prefix = title.slice(0, i).trim();
    if (prefix && prefix !== title && byTitle.has(prefix)) return prefix;
  }
  return null;
}

/** A node's id and the ids of every subject under it, for "books in this subcategory and below". */
export function subjectIdsUnder(node: SubjectNode): string[] {
  return [node._id, ...node.children.flatMap(subjectIdsUnder)];
}

/**
 * A subject and every subject filed under it by title ("X" → "X - Y", "X - Y - Z"), across the whole
 * tree: used when a list is filtered by a subcategory, so its own subcategories' books are included.
 */
export function subjectWithDescendants(all: TaxSubject[], subjectId: string): string[] {
  const subject = all.find(s => s._id === subjectId);
  if (!subject) return subjectId ? [subjectId] : [];
  const prefix = subject.title.trim() + LEVEL_SEPARATOR;
  return [subject._id, ...all.filter(s => s._id !== subject._id && s.title.trim().startsWith(prefix)).map(s => s._id)];
}

/** Fallback used by pages that must render even when taxonomy fails to load. */
export const EMPTY_TAXONOMY: Taxonomy = { categories: [], subjects: [], hasCounts: false };
export const taxonomyOrEmpty = (source: Observable<Taxonomy>) => source.pipe(catchError(() => of(EMPTY_TAXONOMY)));
