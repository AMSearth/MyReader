import type { ParsedBook, ParseProgress } from '../types/book';
import { extractRawPage, loadPdfDocument, type RawPage } from './extractRaw';
import { reflowPagesToChapters } from './reflowText';

function countNonWhitespace(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export async function parsePdfFile(
  file: File,
  onProgress?: (progress: ParseProgress) => void,
  signal?: AbortSignal,
): Promise<{ book: ParsedBook; pdfData: ArrayBuffer }> {
  const pdfData = await file.arrayBuffer();
  const header = new TextDecoder().decode(pdfData.slice(0, 5));
  if (header !== '%PDF-') {
    throw new Error('Selected file is not a valid PDF document.');
  }

  const pdf = await loadPdfDocument(pdfData);
  const totalPages = pdf.numPages;
  const rawPages: RawPage[] = [];
  let usedOcr = false;
  let ocrModule: typeof import('./ocrFallback') | null = null;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (signal?.aborted) {
        throw new DOMException('PDF parsing cancelled.', 'AbortError');
      }

      onProgress?.({
        currentPage: pageNum,
        totalPages,
        stage: 'extracting',
      });

      const page = await pdf.getPage(pageNum);
      let rawPage = await extractRawPage(page, pageNum);
      const charCount = rawPage.spans.reduce(
        (sum, s) => sum + countNonWhitespace(s.str),
        0,
      );

      if (charCount < 25) {
        usedOcr = true;
        onProgress?.({
          currentPage: pageNum,
          totalPages,
          stage: 'ocr',
        });
        if (!ocrModule) {
          ocrModule = await import('./ocrFallback');
        }
        rawPage = await ocrModule.ocrPdfPage(page, pageNum);
      }

      rawPages.push(rawPage);
      page.cleanup();
    }
  } finally {
    if (ocrModule) {
      await ocrModule.terminateOcrWorker();
    }
    await pdf.destroy();
  }

  onProgress?.({
    currentPage: totalPages,
    totalPages,
    stage: 'reflowing',
  });

  const chapters = reflowPagesToChapters(rawPages);
  const cleanTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();

  return {
    book: {
      id: crypto.randomUUID(),
      title: cleanTitle || 'Untitled PDF',
      fileName: file.name,
      totalPages,
      usedOcr,
      addedAt: Date.now(),
      chapters,
    },
    pdfData,
  };
}
