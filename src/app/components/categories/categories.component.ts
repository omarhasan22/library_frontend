import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { SubjectNode, TaxCategory, TaxonomyScope, TaxonomyService, subjectTree } from '../../shared/services/taxonomy.service';
import { normalizeArabic } from '../../shared/utils/arabic';
import { LibraryMode, libraryMode } from '../../shared/library-mode';

interface CategoryView extends TaxCategory {
  /** The category's subjects as a tree (flat in the catalogue; nested in the online library). */
  nodes: SubjectNode[];
  /** Subjects to show (all, or the ones matching the search, with the path down to each match). */
  shownNodes: SubjectNode[];
  /** The category matched by its own title (vs. only through a subject). */
  titleMatch: boolean;
}

/**
 * /categories — every section (القسم) with its subjects (المواضيع) and book counts.
 * /online/categories — the same page over the online library's own tree. There a subject can hold
 * its own subjects (the folders' third level, "X - Y"), which open under it in the same way.
 * Search filters sections and subjects instantly (Arabic-normalized: hamza/taa marbuta/diacritics).
 * ?open=<categoryId> opens that section and scrolls to it (the home page's section tiles link here).
 */
@Component({
  selector: 'app-categories',
  templateUrl: './categories.component.html',
  styleUrls: ['./categories.component.css']
})
export class CategoriesComponent implements OnInit, OnDestroy {
  readonly mode: LibraryMode;
  readonly scope: TaxonomyScope;

  state: 'loading' | 'ok' | 'error' = 'loading';
  hasCounts = false;
  search = '';
  open = new Set<string>();
  /** Subjects whose own subjects are shown, keyed "<categoryId>:<subjectId>". */
  openNodes = new Set<string>();
  private all: CategoryView[] = [];
  view: CategoryView[] = [];
  private openFromLink = '';
  private subs = new Subscription();

  constructor(private taxonomyService: TaxonomyService, private route: ActivatedRoute) {
    this.mode = libraryMode(route);
    this.scope = this.mode.scope;
  }

  ngOnInit(): void {
    this.subs.add(this.route.queryParamMap.subscribe(params => {
      this.openFromLink = params.get('open') || '';
      this.applyOpenLink();
    }));
    this.load();
  }

  ngOnDestroy(): void {
    this.subs.unsubscribe();
  }

  load(): void {
    this.state = 'loading';
    this.taxonomyService.load(this.scope).pipe(catchError(() => of(null))).subscribe(tax => {
      if (!tax) { this.state = 'error'; return; }
      this.hasCounts = tax.hasCounts;
      this.all = [...tax.categories]
        .sort((a, b) => (b.booksCount ?? 0) - (a.booksCount ?? 0) || a.title.localeCompare(b.title, 'ar'))
        .map(c => {
          // Only the online library nests subjects; the catalogue keeps its flat list exactly as before.
          const nodes = this.mode.isOnline
            ? subjectTree(c.subjects)
            : c.subjects.map(s => ({ ...s, shortTitle: s.title, children: [], totalCount: s.booksCount }));
          return { ...c, nodes, shownNodes: nodes, titleMatch: false };
        });
      this.state = 'ok';
      this.applySearch();
      this.applyOpenLink();
    });
  }

  applySearch(): void {
    const q = normalizeArabic(this.search);
    if (!q) {
      this.view = this.all.map(c => ({ ...c, shownNodes: c.nodes, titleMatch: false }));
      return;
    }
    const matches = (text: string) => normalizeArabic(text).includes(q);
    this.openNodes.clear();
    this.view = this.all
      .map(c => {
        const titleMatch = matches(c.title);
        const shownNodes = titleMatch ? c.nodes : this.filterNodes(c._id, c.nodes, matches);
        return { ...c, shownNodes, titleMatch };
      })
      .filter(c => c.titleMatch || c.shownNodes.length > 0);
    // While searching, open the sections whose subjects matched, so the matches are visible.
    this.open = new Set(this.view.filter(c => !c.titleMatch).map(c => c._id));
  }

  clearSearch(): void {
    this.search = '';
    this.open.clear();
    this.openNodes.clear();
    this.applySearch();
  }

  toggle(id: string): void {
    this.open.has(id) ? this.open.delete(id) : this.open.add(id);
  }

  nodeKey(categoryId: string, node: SubjectNode): string {
    return `${categoryId}:${node._id}`;
  }

  toggleNode(categoryId: string, node: SubjectNode): void {
    const key = this.nodeKey(categoryId, node);
    this.openNodes.has(key) ? this.openNodes.delete(key) : this.openNodes.add(key);
  }

  get totalBooks(): number {
    return this.all.reduce((n, c) => n + (c.booksCount ?? 0), 0);
  }

  /** The book list filtered to a section, or to a subject of it. */
  booksParams(categoryId: string, subjectId?: string): Record<string, string> {
    return subjectId ? { category: categoryId, subject: subjectId } : { category: categoryId };
  }

  /** Splits text around the search match for highlighting. */
  parts(text: string): { text: string; hit: boolean }[] {
    const q = normalizeArabic(this.search);
    if (!q) return [{ text, hit: false }];
    // Match on the normalized text, then map back by position (normalization keeps length for most letters).
    const norm = normalizeArabic(text);
    const i = norm.indexOf(q);
    if (i < 0 || norm.length !== text.trim().replace(/\s+/g, ' ').length) return [{ text, hit: false }];
    const t = text.trim().replace(/\s+/g, ' ');
    return [
      { text: t.slice(0, i), hit: false },
      { text: t.slice(i, i + q.length), hit: true },
      { text: t.slice(i + q.length), hit: false }
    ].filter(p => p.text);
  }

  trackById = (_: number, c: { _id: string }) => c._id;

  /**
   * Keeps the subjects that match, or that hold a match further down. A match keeps all of its own
   * subjects; a subject kept only for a match below is opened, so that match is visible.
   */
  private filterNodes(categoryId: string, nodes: SubjectNode[], matches: (t: string) => boolean): SubjectNode[] {
    const out: SubjectNode[] = [];
    for (const node of nodes) {
      if (matches(node.shortTitle)) {
        out.push(node);
        continue;
      }
      const children = this.filterNodes(categoryId, node.children, matches);
      if (children.length) {
        out.push({ ...node, children });
        this.openNodes.add(this.nodeKey(categoryId, node));
      }
    }
    return out;
  }

  /** ?open=<id>: open that section and bring it into view once the list is drawn. */
  private applyOpenLink(): void {
    const id = this.openFromLink;
    if (!id || this.state !== 'ok' || !this.all.some(c => c._id === id)) return;
    this.open.add(id);
    setTimeout(() => document.getElementById('cat-row-' + id)?.scrollIntoView({ block: 'start' }));
  }
}
