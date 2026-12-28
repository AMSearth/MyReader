import type { Book, ParseProgress } from '../types/book';
import { extractRawPage, loadPdfDocument, type RawPage } from './extractRaw';
import { ocrPdfPage, terminateOcrWorker } from './ocrFallback';
import { reflowPagesToChapters } from './reflowText';

function countNonWhitespace(text: string): number {
  return text.replace(/\s+/g, '').length;
}

export async function parsePdfFile(
  file: File,
  onProgress?: (progress: ParseProgress) => void,
): Promise<Book> {
  const pdfData = await file.arrayBuffer();
  const pdf = await loadPdfDocument(pdfData);
  const totalPages = pdf.numPages;
  const rawPages: RawPage[] = [];
  let usedOcr = false;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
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
        rawPage = await ocrPdfPage(page, pageNum);
      }

      rawPages.push(rawPage);
      page.cleanup();
    }
  } finally {
    await terminateOcrWorker();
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
    id: crypto.randomUUID(),
    title: cleanTitle || 'Untitled PDF',
    fileName: file.name,
    totalPages,
    usedOcr,
    addedAt: Date.now(),
    chapters,
    pdfData,
  };
}
