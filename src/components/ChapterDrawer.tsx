import { useEffect, useRef } from 'react';
import type { Chapter } from '../types/book';

interface ChapterDrawerProps {
  open: boolean;
  chapters: Chapter[];
  activeChapterIndex: number;
  onSelectChapter: (index: number) => void;
  onClose: () => void;
}

export function ChapterDrawer({
  open,
  chapters,
  activeChapterIndex,
  onSelectChapter,
  onClose,
}: ChapterDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === dialogRef.current) onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className="reader-dialog"
      aria-label="Table of Contents"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
    >
      <div className="dialog-header">
        <h3>Chapters ({chapters.length})</h3>
        <button type="button" onClick={onClose} aria-label="Close chapters">
          ✕
        </button>
      </div>

      <div className="dialog-body">
        <ul className="chapter-list">
          {chapters.map((ch, idx) => (
            <li key={ch.id}>
              <button
                type="button"
                className={`chapter-item ${idx === activeChapterIndex ? 'active' : ''}`}
                onClick={() => {
                  onSelectChapter(idx);
                  onClose();
                }}
              >
                <span>{ch.title}</span>
                <span className="chapter-indicator">p.{ch.startPage}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
