export type BookVisibility = 'public' | 'online_only';

export interface BookDocument {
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
  /** True when the book has a PDF (stored in B2; open it through the document endpoint). */
  hasDocument?: boolean;
  document?: BookDocument;
  createdAt?: Date;
  updatedAt?: Date;
}