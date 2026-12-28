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
  const maxIdx = Math.max(0, book.chapters.length - 1);
  const initialCh = Math.min(initialProgress.chapterIndex, maxIdx);

  const [startChapter, setStartChapter] = useState(initialCh);
  const [endChapter, setEndChapter] = useState(() => Math.min(initialCh + 1, maxIdx));
  const [activeChapter, setActiveChapter] = useState(initialCh);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const [originalMode, setOriginalMode] = useState(false);
  const [pdfPageNum, setPdfPageNum] = useState(
    book.chapters[initialCh]?.startPage ?? 1,
  );
  const [pdfError, setPdfError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const restoredScrollRef = useRef(false);

  const visibleChapters = useMemo(
    () =>
      book.chapters
        .slice(startChapter, endChapter + 1)
        .map((ch, offset) => ({ chapter: ch, index: startChapter + offset })),
    [book.chapters, startChapter, endChapter],
  );

  // Scroll to saved paragraph on initial mount
  useEffect(() => {
    if (originalMode || restoredScrollRef.current) return;
    restoredScrollRef.current = true;
    const targetIdx = initialProgress.blockIndex;
    if (targetIdx > 0) {
      const el = document.querySelector(
        `[data-ch-idx="${initialCh}"][data-block-idx="${targetIdx}"]`,
      );
      el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
    }
  }, [originalMode, initialCh, initialProgress.blockIndex]);

  // Endless scroll: append next chapter when bottom sentinel approaches viewport
  useEffect(() => {
    if (originalMode || endChapter >= maxIdx) return;
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setEndChapter((prev) => Math.min(maxIdx, prev + 1));
        }
      },
      { rootMargin: '600px 0px' },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [originalMode, endChapter, maxIdx]);

  // Track visible chapter & paragraph for progress persistence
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
        const target = visible.target as HTMLElement;
        const chIdx = Number(target.dataset.chIdx ?? 0);
        const blkIdx = Number(target.dataset.blockIdx ?? 0);
        setActiveChapter(chIdx);
        saveProgress(book.id, {
          chapterIndex: chIdx,
          blockIndex: blkIdx,
          updatedAt: Date.now(),
        });
      },
      { rootMargin: '-10% 0px -75% 0px' },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [book.id, startChapter, endChapter, originalMode]);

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

  const jumpToChapter = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx > maxIdx) return;
    setStartChapter(nextIdx);
    setEndChapter(Math.min(nextIdx + 1, maxIdx));
    setActiveChapter(nextIdx);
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
      setPdfPageNum(book.chapters[activeChapter]?.startPage ?? 1);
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
          {startChapter > 0 && (
            <div className="load-prev-wrap">
              <button
                type="button"
                onClick={() => setStartChapter((prev) => Math.max(0, prev - 1))}
              >
                ↑ Load Previous Chapter
              </button>
            </div>
          )}

          {visibleChapters.map(({ chapter, index }) => (
            <article key={chapter.id} className="chapter-section">
              {chapter.blocks.map((block, idx) =>
                block.type === 'heading' ? (
                  <h2
                    key={block.id}
                    data-ch-idx={index}
                    data-block-idx={idx}
                    className="chapter-heading"
                  >
                    {block.text}
                  </h2>
                ) : (
                  <p
                    key={block.id}
                    data-ch-idx={index}
                    data-block-idx={idx}
                    className="novel-para"
                  >
                    {block.text}
                  </p>
                ),
              )}
            </article>
          ))}

          <div ref={sentinelRef} className="endless-sentinel">
            {endChapter < maxIdx ? (
              <span className="chapter-indicator">Loading next chapter…</span>
            ) : (
              <span className="chapter-indicator">— End of Book —</span>
            )}
          </div>
        </main>
      )}

      <ChapterDrawer
        open={chaptersOpen}
        chapters={book.chapters}
        activeChapterIndex={activeChapter}
        onSelectChapter={jumpToChapter}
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
