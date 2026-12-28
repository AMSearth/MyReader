import { useCallback, useEffect, useRef, useState } from 'react';
import { LibraryView } from './components/LibraryView';
import { ReaderView } from './components/ReaderView';
import { SettingsPanel } from './components/SettingsPanel';
import {
  listBooksMeta,
  loadBook,
  loadCustomFont,
  loadSettings,
  saveSettings,
} from './storage/bookStore';
import type { BookMeta, ParsedBook, ReaderSettings } from './types/book';

export function App() {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [activeBook, setActiveBook] = useState<ParsedBook | null>(null);
  const [settings, setSettings] = useState<ReaderSettings>(() => loadSettings());
  const [librarySettingsOpen, setLibrarySettingsOpen] = useState(false);
  const loadedFontsRef = useRef(new Set<string>());

  const refreshBooks = useCallback(async () => {
    const list = await listBooksMeta();
    setBooks(list);
  }, []);

  useEffect(() => {
    refreshBooks();
  }, [refreshBooks]);

  // Register custom fonts from IndexedDB once per font name
  useEffect(() => {
    for (const fontName of settings.customFonts) {
      if (loadedFontsRef.current.has(fontName)) continue;
      loadedFontsRef.current.add(fontName);
      loadCustomFont(fontName)
        .then((dataUrl) => {
          if (!dataUrl) return;
          const face = new FontFace(fontName, `url(${dataUrl})`);
          return face.load().then((loaded) => {
            document.fonts.add(loaded);
          });
        })
        .catch(() => {});
    }
  }, [settings.customFonts]);

  // Apply CSS custom properties & theme to :root
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    root.style.setProperty('--reader-font', settings.fontFamily);
    root.style.setProperty('--reader-size', `${settings.fontSize}px`);
    root.style.setProperty('--reader-line-height', String(settings.lineHeight));
    root.style.setProperty('--reader-width', `${settings.maxWidth}px`);
    root.style.setProperty('--reader-align', settings.textAlign);
  }, [settings]);

  const handleSettingsChange = (next: ReaderSettings) => {
    setSettings(next);
    saveSettings(next);
  };

  const handleOpenBook = async (id: string) => {
    const book = await loadBook(id);
    if (book) setActiveBook(book);
  };

  if (activeBook) {
    return (
      <ReaderView
        book={activeBook}
        settings={settings}
        onSettingsChange={handleSettingsChange}
        onBack={() => {
          setActiveBook(null);
          refreshBooks();
        }}
      />
    );
  }

  return (
    <>
      <LibraryView
        books={books}
        onOpenBook={handleOpenBook}
        onRefresh={refreshBooks}
        onOpenSettings={() => setLibrarySettingsOpen(true)}
      />
      <SettingsPanel
        open={librarySettingsOpen}
        settings={settings}
        onChange={handleSettingsChange}
        onClose={() => setLibrarySettingsOpen(false)}
      />
    </>
  );
}
