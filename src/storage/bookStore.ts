import { del, get, keys, set } from 'idb-keyval';
import type {
  BookMeta,
  ParsedBook,
  ReaderSettings,
  ReadingProgress,
} from '../types/book';

const META_PREFIX = 'myreader:meta:';
const BOOK_PREFIX = 'myreader:book:';
const PDF_PREFIX = 'myreader:pdf:';
const FONT_PREFIX = 'myreader:font:';
const SETTINGS_KEY = 'myreader:settings:v1';
const PROGRESS_PREFIX = 'myreader:progress:';

export const DEFAULT_SETTINGS: ReaderSettings = {
  fontFamily: "'Literata', Georgia, serif",
  fontSize: 19,
  lineHeight: 1.75,
  maxWidth: 720,
  textAlign: 'left',
  theme: 'sepia',
  customFonts: [],
};

export async function saveBook(book: ParsedBook, pdfData: ArrayBuffer): Promise<void> {
  const meta: BookMeta = {
    id: book.id,
    title: book.title,
    fileName: book.fileName,
    totalPages: book.totalPages,
    usedOcr: book.usedOcr,
    addedAt: book.addedAt,
    chapterCount: book.chapters.length,
  };
  await Promise.all([
    set(`${META_PREFIX}${book.id}`, meta),
    set(`${BOOK_PREFIX}${book.id}`, book),
    set(`${PDF_PREFIX}${book.id}`, pdfData),
  ]);
}

export async function loadBook(id: string): Promise<ParsedBook | undefined> {
  return get<ParsedBook>(`${BOOK_PREFIX}${id}`);
}

export async function loadBookPdf(id: string): Promise<ArrayBuffer | undefined> {
  return get<ArrayBuffer>(`${PDF_PREFIX}${id}`);
}

export async function deleteBook(id: string): Promise<void> {
  await Promise.all([
    del(`${META_PREFIX}${id}`),
    del(`${BOOK_PREFIX}${id}`),
    del(`${PDF_PREFIX}${id}`),
  ]);
  localStorage.removeItem(`${PROGRESS_PREFIX}${id}`);
}

export async function listBooksMeta(): Promise<BookMeta[]> {
  const allKeys = await keys();
  const metaKeys = allKeys.filter(
    (k): k is string => typeof k === 'string' && k.startsWith(META_PREFIX),
  );

  const metas = await Promise.all(metaKeys.map((k) => get<BookMeta>(k)));
  return metas
    .filter((m): m is BookMeta => Boolean(m))
    .sort((a, b) => b.addedAt - a.addedAt);
}

export async function saveCustomFont(name: string, dataUrl: string): Promise<void> {
  await set(`${FONT_PREFIX}${name}`, dataUrl);
}

export async function loadCustomFont(name: string): Promise<string | undefined> {
  return get<string>(`${FONT_PREFIX}${name}`);
}

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    const customFonts = Array.isArray(parsed.customFonts)
      ? parsed.customFonts.filter((f: unknown): f is string => typeof f === 'string')
      : [];
    return { ...DEFAULT_SETTINGS, ...parsed, customFonts };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ReaderSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadProgress(bookId: string): ReadingProgress {
  try {
    const raw = localStorage.getItem(`${PROGRESS_PREFIX}${bookId}`);
    if (!raw) return { chapterIndex: 0, blockIndex: 0, updatedAt: 0 };
    return JSON.parse(raw);
  } catch {
    return { chapterIndex: 0, blockIndex: 0, updatedAt: 0 };
  }
}

export function saveProgress(bookId: string, progress: ReadingProgress): void {
  try {
    localStorage.setItem(`${PROGRESS_PREFIX}${bookId}`, JSON.stringify(progress));
  } catch {
    // Ignore storage quota errors
  }
}
