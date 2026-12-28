import { useEffect, useMemo, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { loadPdfDocument } from '../pdf/extractRaw';
import { loadBookPdf, loadProgress, saveProgress } from '../storage/bookStore';
import type { ParsedBook, ReaderSettings } from '../types/book';
import { ChapterDrawer } from './ChapterDrawer';
import { SettingsPanel } from './SettingsPanel';

interface ReaderViewProps {
  book: ParsedBook;
  settings: ReaderSettings;
  onSettingsChange: (next: ReaderSettings) => void;
  onBack: () => void;
}

export function ReaderView({
  book,
  settings,
  onSettingsChange,
  onBack,
}: ReaderViewProps) {
  const initialProgress = useMemo(() => loadProgress(book.id), [book.id]);
  const [chapterIndex, setChapterIndex] = useState(() =>
    Math.min(initialProgress.chapterIndex, Math.max(0, book.chapters.length - 1)),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [originalMode, setOriginalMode] = useState(false);
  const [pdfPageNum, setPdfPageNum] = useState(
    book.chapters[chapterIndex]?.startPage ?? 1,
  );
  const [pdfError, setPdfError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const restoredScrollRef = useRef(false);

  const chapter = book.chapters[chapterIndex];

  // Scroll to saved paragraph on initial mount
  useEffect(() => {
    if (originalMode || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const targetIdx = initialProgress.blockIndex;
    if (targetIdx > 0) {
      const el = document.querySelector(`[data-block-idx="${targetIdx}"]`);
      el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
    }
  }, [originalMode, initialProgress.blockIndex]);

  // Track visible paragraph for progress persistence
  useEffect(() => {
    if (originalMode) return;
    const elements = Array.from(document.querySelectorAll('[data-block-idx]'));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (!visible) return;
        const idx = Number((visible.target as HTMLElement).dataset.blockIdx ?? 0);
        saveProgress(book.id, {
          chapterIndex,
          blockIndex: idx,
          updatedAt: Date.now(),
        });
      },
      { rootMargin: '-10% 0px -75% 0px' },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [book.id, chapterIndex, originalMode]);

  // Cleanup PDF document when book changes or component unmounts
  useEffect(() => {
    return () => {
      renderTaskRef.current?.cancel();
      renderTaskRef.current = null;
      pdfDocRef.current?.destroy();
      pdfDocRef.current = null;
    };
  }, [book.id]);

  // Render Original PDF Page when toggled on
  useEffect(() => {
    if (!originalMode) return;
    let cancelled = false;
    setPdfError(null);

    async function renderPage() {
      try {
        if (!pdfDocRef.current) {
          const pdfData = await loadBookPdf(book.id);
          if (!pdfData) {
            if (!cancelled) setPdfError('Original PDF binary not found in cache.');
            return;
          }
          if (cancelled) return;
          pdfDocRef.current = await loadPdfDocument(pdfData);
        }
        if (cancelled || !canvasRef.current) return;

        renderTaskRef.current?.cancel();
        const page = await pdfDocRef.current.getPage(pdfPageNum);
        if (cancelled || !canvasRef.current) return;

        const scale = Math.min(2, window.devicePixelRatio || 1.5);
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        canvas.width = viewport.width;
        canvas.height = viewport.height;

        const ctx = canvas.getContext('2d');
        if (ctx) {
          const task = page.render({ canvasContext: ctx, viewport });
          renderTaskRef.current = task;
          await task.promise;
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'RenderingCancelledException') {
          return;
        }
        if (!cancelled) {
          setPdfError('Failed to render original PDF page.');
        }
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel();
    };
  }, [originalMode, pdfPageNum, book.id]);

  const goToChapter = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= book.chapters.length) return;
    setChapterIndex(nextIdx);
    setPdfPageNum(book.chapters[nextIdx].startPage);
    saveProgress(book.id, {
      chapterIndex: nextIdx,
      blockIndex: 0,
      updatedAt: Date.now(),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleOriginalMode = () => {
    if (!originalMode) {
      setPdfPageNum(chapter?.startPage ?? 1);
    }
    setOriginalMode((prev) => !prev);
  };

  return (
    <div className="reader-shell">
      <header className="reader-topbar">
        <button type="button" onClick={onBack} aria-label="Back to library">
          ← <span className="hide-mobile">Library</span>
        </button>

        <h1 className="reader-title" title={book.title}>
          {book.title}
        </h1>

        <div className="reader-actions">
          <button
            type="button"
            onClick={() => setChaptersOpen(true)}
            aria-label="Open chapters"
          >
            ☰ <span className="hide-mobile">Chapters</span>
          </button>

          <button
            type="button"
            className={originalMode ? 'primary' : ''}
            onClick={toggleOriginalMode}
            title="Switch between Webnovel continuous text and original PDF page"
          >
            {originalMode ? 'Novel Mode' : 'Original PDF'}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Reading settings"
          >
            Aa
          </button>
        </div>
      </header>

      {originalMode ? (
        <main className="pdf-canvas-wrap">
          <div className="reader-actions">
            <button
              type="button"
              disabled={pdfPageNum <= 1}
              onClick={() => setPdfPageNum((p) => Math.max(1, p - 1))}
            >
              ← Prev Page
            </button>
            <span className="chapter-indicator">
              Page {pdfPageNum} / {book.totalPages}
            </span>
            <button
              type="button"
              disabled={pdfPageNum >= book.totalPages}
              onClick={() => setPdfPageNum((p) => Math.min(book.totalPages, p + 1))}
            >
              Next Page →
            </button>
          </div>
          {pdfError ? (
            <p style={{ color: '#dc2626' }}>{pdfError}</p>
          ) : (
            <canvas ref={canvasRef} />
          )}
        </main>
      ) : (
        <main className="reader-content">
          {chapter?.blocks.map((block, idx) =>
            block.type === 'heading' ? (
              <h2 key={block.id} data-block-idx={idx} className="chapter-heading">
                {block.text}
              </h2>
            ) : (
              <p key={block.id} data-block-idx={idx} className="novel-para">
                {block.text}
              </p>
            ),
          )}

          <nav className="chapter-nav" aria-label="Chapter navigation">
            <button
              type="button"
              disabled={chapterIndex <= 0}
              onClick={() => goToChapter(chapterIndex - 1)}
            >
              ← Prev Chapter
            </button>
            <span className="chapter-indicator">
              {chapterIndex + 1} / {book.chapters.length}
            </span>
            <button
              type="button"
              className="primary"
              disabled={chapterIndex >= book.chapters.length - 1}
              onClick={() => goToChapter(chapterIndex + 1)}
            >
              Next Chapter →
            </button>
          </nav>
        </main>
      )}

      <ChapterDrawer
        open={chaptersOpen}
        chapters={book.chapters}
        activeChapterIndex={chapterIndex}
        onSelectChapter={goToChapter}
        onClose={() => setChaptersOpen(false)}
      />

      <SettingsPanel
        open={settingsOpen}
        settings={settings}
        onChange={onSettingsChange}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  );
}
