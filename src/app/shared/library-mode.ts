import { ActivatedRoute } from '@angular/router';
import { TaxonomyScope } from './services/taxonomy.service';

/**
 * Which library a shared page shows: the physical catalogue, or the online library. Pages used by
 * both (home, sections) read it from their route's data: `data: { scope: 'online' }` under /online.
 * The online library has no shelves, so its pages hide every location (map, room/stand/shelf codes).
 */
export interface LibraryMode {
  scope: TaxonomyScope;
  isOnline: boolean;
  /** The library's home page, its book list, and its sections page. */
  home: string;
  books: string;
  categories: string;
  /** A book's page: ['/books', id] or ['/online/books', id]. */
  bookLink(id: string | undefined): string[];
}

const CATALOGUE: LibraryMode = {
  scope: 'catalogue',
  isOnline: false,
  home: '/',
  books: '/books',
  categories: '/categories',
  bookLink: id => ['/books', id || '']
};

const ONLINE: LibraryMode = {
  scope: 'online',
  isOnline: true,
  home: '/online',
  books: '/online/books',
  categories: '/online/categories',
  bookLink: id => ['/online/books', id || '']
};

export function libraryMode(route: ActivatedRoute): LibraryMode {
  return route.snapshot.data['scope'] === 'online' ? ONLINE : CATALOGUE;
}
