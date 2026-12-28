import { createWorker, type Worker } from 'tesseract.js';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { RawPage, RawSpan } from './extractRaw';

let ocrWorker: Worker | null = null;

async function getOcrWorker(): Promise<Worker> {
  if (!ocrWorker) {
    ocrWorker = await createWorker('eng');
  }
  return ocrWorker;
}

export async function terminateOcrWorker(): Promise<void> {
  if (ocrWorker) {
    await ocrWorker.terminate();
    ocrWorker = null;
  }
}

export async function ocrPdfPage(
  page: PDFPageProxy,
  pageNumber: number,
): Promise<RawPage> {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(2.0, 2400 / maxDim);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      pageNumber,
      width: baseViewport.width,
      height: baseViewport.height,
      spans: [],
    };
  }

  await page.render({ canvasContext: ctx, viewport }).promise;

  const worker = await getOcrWorker();
  const { data } = await worker.recognize(canvas);
  const spans: RawSpan[] = [];

  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        const text = line.text.trim();
        if (!text) continue;
        const bbox = line.bbox;
        const height = (bbox.y1 - bbox.y0) / scale;
        spans.push({
          str: text,
          x: bbox.x0 / scale,
          y: bbox.y1 / scale,
          width: (bbox.x1 - bbox.x0) / scale,
          height,
          fontSize: Math.max(8, height * 0.85),
          hasEOL: true,
        });
      }
    }
  }

  // Fallback if blocks are empty but raw text exists
  if (spans.length === 0 && data.text.trim()) {
    const lines = data.text.split(/\r?\n/).filter((l) => l.trim());
    lines.forEach((line, idx) => {
      spans.push({
        str: line.trim(),
        x: 40,
        y: 60 + idx * 18,
        width: baseViewport.width - 80,
        height: 14,
        fontSize: 12,
        hasEOL: true,
      });
    });
  }

  canvas.width = 0;
  canvas.height = 0;

  return {
    pageNumber,
    width: baseViewport.width,
    height: baseViewport.height,
    spans,
  };
}
