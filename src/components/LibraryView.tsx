import { useRef, useState } from 'react';
import { deleteBook, saveBook } from '../storage/bookStore';
import type { BookMeta, ParseProgress } from '../types/book';

interface LibraryViewProps {
  books: BookMeta[];
  onOpenBook: (id: string) => void;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
}

export function LibraryView({
  books,
  onOpenBook,
  onRefresh,
  onOpenSettings,
}: LibraryViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState<ParseProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please select a valid .pdf file.');
      return;
    }

    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const { parsePdfFile } = await import('../pdf/parsePdf');
      const { book, pdfData } = await parsePdfFile(
        file,
        setParsing,
        controller.signal,
      );
      await saveBook(book, pdfData);
      await onRefresh();
      onOpenBook(book.id);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('PDF processing cancelled.');
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to parse PDF file.',
        );
      }
    } finally {
      abortRef.current = null;
      setParsing(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  const handleDelete = async (id: string) => {
    await deleteBook(id);
    await onRefresh();
  };

  const pct = parsing
    ? Math.round((parsing.currentPage / Math.max(1, parsing.totalPages)) * 100)
    : 0;

  return (
    <div className="library-shell">
      <header className="library-header">
        <div>
          <h1>MyReader</h1>
          <p className="library-subtitle">
            Convert any PDF into a continuous, custom-font webnovel experience
          </p>
        </div>
        <button type="button" onClick={onOpenSettings}>
          Aa Theme & Fonts
        </button>
      </header>

      <section
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleFile(file);
            e.target.value = '';
          }}
        />

        <strong>Drop a PDF here</strong>
        <p>
          Supports digital novels, multi-column PDFs, and scanned PDFs (auto OCR)
        </p>

        <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
          <button
            type="button"
            className="primary"
            disabled={Boolean(parsing)}
            onClick={() => fileInputRef.current?.click()}
          >
            {parsing ? 'Processing PDF…' : 'Choose PDF File'}
          </button>
          {parsing && (
            <button type="button" onClick={() => abortRef.current?.abort()}>
              Cancel
            </button>
          )}
        </div>

        {parsing && (
          <div className="progress-box">
            <div className="chapter-indicator">
              {parsing.stage === 'ocr'
                ? `Running OCR on scanned page ${parsing.currentPage} of ${parsing.totalPages}…`
                : parsing.stage === 'reflowing'
                  ? 'Reflowing paragraphs & chapters…'
                  : `Extracting page ${parsing.currentPage} of ${parsing.totalPages}…`}
            </div>
            <div className="progress-bar">
              <div className="progress-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {error && (
          <p style={{ color: '#dc2626', marginTop: '0.75rem' }}>{error}</p>
        )}
      </section>

      {books.length > 0 && (
        <section>
          <h2 style={{ fontSize: '1.1rem', marginBottom: '0.9rem' }}>
            Your Library ({books.length})
          </h2>
          <div className="book-grid">
            {books.map((b) => (
              <article key={b.id} className="book-card">
                <div>
                  <h3>{b.title}</h3>
                  <div className="book-meta">
                    <span>{b.totalPages} pages</span>
                    <span>•</span>
                    <span>{b.chapterCount} chapters</span>
                    {b.usedOcr && <span className="badge">OCR</span>}
                  </div>
                </div>
                <div className="book-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => onOpenBook(b.id)}
                  >
                    Read
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(b.id)}
                    aria-label={`Delete ${b.title}`}
                  >
                    🗑
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
