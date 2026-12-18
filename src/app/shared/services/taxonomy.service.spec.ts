import { SubjectNode, TaxSubject, subjectIdsUnder, subjectTree, subjectWithDescendants } from './taxonomy.service';

const s = (_id: string, title: string, booksCount?: number): TaxSubject => ({ _id, title, booksCount });

describe('subjectTree (online library levels)', () => {
  const subjects = [
    s('a', 'علم القراءات', 2),
    s('a1', 'علم القراءات - الطيبة', 5),
    s('a2', 'علم القراءات - الشاطبية والدرة', 1),
    s('b', 'تفاسير', 4),
    s('c', 'تاريخ - السيرة النبوية', 3), // " - " but no "تاريخ" subject here: stays at the top
    s('d', 'دايمن', 0),
    s('d1', 'دايمن - مؤلفات', 0)
  ];

  it('puts "X - Y" under "X" with the short title, and totals the counts', () => {
    const tree = subjectTree(subjects);
    expect(tree.map(n => n._id)).toEqual(['a', 'b', 'c', 'd']); // most books first (a: 2 + 5 + 1)
    const qiraat = tree[0];
    expect(qiraat.totalCount).toBe(8);
    expect(qiraat.children.map(n => n.shortTitle)).toEqual(['الطيبة', 'الشاطبية والدرة']);
    expect(qiraat.children[0].title).toBe('علم القراءات - الطيبة');
    expect(tree.find(n => n._id === 'c')!.shortTitle).toBe('تاريخ - السيرة النبوية');
    expect(tree.find(n => n._id === 'd')!.totalCount).toBe(0);
  });

  it('nests deeper levels under the longest matching parent', () => {
    const tree = subjectTree([s('x', 'أ'), s('xy', 'أ - ب'), s('xyz', 'أ - ب - ج')]);
    expect(tree.length).toBe(1);
    expect(tree[0].children[0]._id).toBe('xy');
    expect(tree[0].children[0].children[0].shortTitle).toBe('ج');
    expect(subjectIdsUnder(tree[0])).toEqual(['x', 'xy', 'xyz']);
  });

  it('leaves counts undefined when the API sends none', () => {
    const tree: SubjectNode[] = subjectTree([s('a', 'أ'), s('b', 'أ - ب')]);
    expect(tree[0].totalCount).toBeUndefined();
  });

  it('widens a subject filter to the subjects filed under it', () => {
    expect(subjectWithDescendants(subjects, 'a')).toEqual(['a', 'a1', 'a2']);
    expect(subjectWithDescendants(subjects, 'b')).toEqual(['b']);
    expect(subjectWithDescendants(subjects, 'unknown')).toEqual(['unknown']);
    expect(subjectWithDescendants(subjects, '')).toEqual([]);
  });
});
