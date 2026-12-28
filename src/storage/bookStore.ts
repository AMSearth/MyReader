import { del, get, keys, set } from 'idb-keyval';
import type { Book, BookMeta, ReaderSettings, ReadingProgress } from '../types/book';

const BOOK_PREFIX = 'myreader:book:';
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

export async function saveBook(book: Book): Promise<void> {
  await set(`${BOOK_PREFIX}${book.id}`, book);
}

export async function loadBook(id: string): Promise<Book | undefined> {
  return get<Book>(`${BOOK_PREFIX}${id}`);
}

export async function deleteBook(id: string): Promise<void> {
  await del(`${BOOK_PREFIX}${id}`);
  localStorage.removeItem(`${PROGRESS_PREFIX}${id}`);
}

export async function listBooksMeta(): Promise<BookMeta[]> {
  const allKeys = await keys();
  const bookKeys = allKeys.filter(
    (k): k is string => typeof k === 'string' && k.startsWith(BOOK_PREFIX),
  );

  const metas: BookMeta[] = [];
  for (const key of bookKeys) {
    const book = await get<Book>(key);
    if (book) {
      metas.push({
        id: book.id,
        title: book.title,
        fileName: book.fileName,
        totalPages: book.totalPages,
        usedOcr: book.usedOcr,
        addedAt: book.addedAt,
        chapterCount: book.chapters.length,
      });
    }
  }

  return metas.sort((a, b) => b.addedAt - a.addedAt);
}

export function loadSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: ReaderSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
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
  localStorage.setItem(`${PROGRESS_PREFIX}${bookId}`, JSON.stringify(progress));
}
