import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export interface RawSpan {
  str: string;
  x: number;
  /** Top-down Y coordinate in viewport pixels */
  y: number;
  width: number;
  height: number;
  fontSize: number;
  hasEOL: boolean;
}

export interface RawPage {
  pageNumber: number;
  width: number;
  height: number;
  spans: RawSpan[];
}

export async function loadPdfDocument(data: ArrayBuffer): Promise<PDFDocumentProxy> {
  const copy = data.slice(0);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  return loadingTask.promise;
}

export async function extractRawPage(
  page: PDFPageProxy,
  pageNumber: number,
): Promise<RawPage> {
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();
  const spans: RawSpan[] = [];

  for (const item of textContent.items) {
    if (!('str' in item)) continue;
    const str = item.str;
    if (!str && !item.hasEOL) continue;

    const tx = item.transform;
    const fontSize = Math.hypot(tx[0], tx[1]) || item.height || 12;
    const x = tx[4];
    const y = viewport.height - tx[5];

    spans.push({
      str,
      x,
      y,
      width: item.width,
      height: item.height || fontSize,
      fontSize,
      hasEOL: item.hasEOL,
    });
  }

  return {
    pageNumber,
    width: viewport.width,
    height: viewport.height,
    spans,
  };
}
