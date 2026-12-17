export type BookVisibility = 'public' | 'online_only';

/** One PDF of a book (a volume). The B2 key never reaches the browser. */
export interface BookDocument {
  /** Shown in the reader and the volume lists ("الجزء 1", "المقدمة"…); empty = "الجزء n". */
  label?: string;
  fileName?: string;
  sizeBytes?: number;
  pageCount?: number;
  uploadedAt?: string;
}

export class Book {
  _id?: string;
  title?: string;
  normalizeTile?: string;
  address: {
    roomNumber: string;
    wallNumber: string;
    shelfNumber: string;
    bookNumber: string;
  };
  // Arrays to support multiple entries
  authors: Array<{
    name?: string,
    _id?: string
  }>;
  category: {
    title?: string,
    _id?: string
  }; // Single object, not array
  subject: {
    title?: string,
    _id?: string
  }; // Single object, not array
  numberOfVolumes?: number; // عدد الأجزاء
  numberOfFolders?: number; // عدد المجلدات
  publishers?: Array<{
    title?: string,
    _id?: string
  }>;
  editors?: Array<{
    name?: string,
    _id?: string
  }>;             // المحقق
  commentators?: Array<{
    name?: string,
    _id?: string
  }>;             // الشارح
  caretakers: Array<{
    name?: string,
    _id?: string
  }>;         // اعتنى به
  muhashis?: { _id?: string; name: string }[];

  editionNumber?: number;   // رقم الطبعة
  publicationYear?: number; // سنة الطباعة
  pageCount?: number;       // عدد الصفحات
  notes?: string;
  imageUrl?: string;
  /** 'online_only' books exist only in the online library (never in the public catalogue). */
  visibility?: BookVisibility;
  /** True when the book has at least one PDF (stored in B2; open it through the document endpoint). */
  hasDocument?: boolean;
  /** The book's PDFs in reading order: volume n is documents[n - 1]. */
  documents?: BookDocument[];
  /** documents.length, also sent by list endpoints. */
  documentCount?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

/** Number of PDFs (volumes) of a book, whichever of the two fields the endpoint sent. */
export function volumeCount(book: Pick<Book, 'documents' | 'documentCount' | 'hasDocument'> | null | undefined): number {
  if (!book) return 0;
  if (Array.isArray(book.documents)) return book.documents.length;
  return book.documentCount ?? (book.hasDocument ? 1 : 0);
}

/** A volume's display name: its label, or "الجزء n" (n is 1-based). */
export function volumeLabel(doc: BookDocument | null | undefined, n: number): string {
  return (doc?.label || '').trim() || `الجزء ${n}`;
}
