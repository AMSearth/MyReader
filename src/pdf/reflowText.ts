import type { Chapter, ContentBlock } from '../types/book';
import type { RawPage, RawSpan } from './extractRaw';

interface VisualLine {
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  pageNumber: number;
  pageWidth: number;
}

interface OrderedSpan extends RawSpan {
  column: number;
}

const STRICT_CHAPTER_REGEX =
  /^(chapter|law|prologue|epilogue|interlude|part|book|section|act|volume)(\s+(\d+|[ivxlcdm]+)\b|\s*[:.\-—]|$)/i;
const PAGE_NUMBER_REGEX = /^(page\s*)?[-–—]?\s*\d{1,4}\s*[-–—]?$/i;
const DECORATIVE_ONLY_REGEX = /^[\s•·*—–\-_=~|❦❖✦✧▪▫■□●○◆◇]+$/;

function normalizePdfText(str: string): string {
  return str
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ');
}

function computeMedianFontSize(pages: RawPage[]): number {
  const sizes: number[] = [];
  for (const page of pages) {
    for (const s of page.spans) {
      if (s.str.trim().length > 0) sizes.push(Math.round(s.fontSize * 10) / 10);
    }
  }
  if (sizes.length === 0) return 12;
  sizes.sort((a, b) => a - b);
  return sizes[Math.floor(sizes.length / 2)];
}

/**
 * Detects whether a page has a two-column layout and returns column-ordered spans.
 */
function orderSpansByColumns(page: RawPage): OrderedSpan[] {
  const nonEmpty = page.spans.filter((s) => s.str.trim().length > 0);
  if (nonEmpty.length < 10) {
    return nonEmpty.map((s) => ({ ...s, column: 0 }));
  }

  const midX = page.width / 2;
  const gutterHalf = page.width * 0.04;
  let leftCount = 0;
  let rightCount = 0;
  let crossingCount = 0;

  for (const s of nonEmpty) {
    const endX = s.x + s.width;
    if (endX < midX - gutterHalf) leftCount++;
    else if (s.x > midX + gutterHalf) rightCount++;
    else crossingCount++;
  }

  const isTwoColumn =
    leftCount >= 8 &&
    rightCount >= 8 &&
    crossingCount < (leftCount + rightCount) * 0.12;

  if (!isTwoColumn) {
    return [...nonEmpty]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((s) => ({ ...s, column: 0 }));
  }

  const left = nonEmpty
    .filter((s) => s.x + s.width / 2 <= midX)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((s) => ({ ...s, column: 0 }));
  const right = nonEmpty
    .filter((s) => s.x + s.width / 2 > midX)
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((s) => ({ ...s, column: 1 }));

  return [...left, ...right];
}

function groupIntoLines(page: RawPage): VisualLine[] {
  const ordered = orderSpansByColumns(page);

  // Cluster spans by column + Y-tolerance FIRST, then sort each cluster strictly by X.
  // This prevents subpixel Y jitter (e.g. 100.0 vs 100.5) from scrambling word order.
  const yClusters: Array<{ column: number; y: number; fontSize: number; spans: OrderedSpan[] }> = [];

  for (const span of ordered) {
    if (!span.str.trim()) continue;
    const prev = yClusters[yClusters.length - 1];
    const tol = prev ? Math.max(4, prev.fontSize * 0.5) : 4;
    if (prev && prev.column === span.column && Math.abs(span.y - prev.y) <= tol) {
      prev.spans.push(span);
      prev.fontSize = Math.max(prev.fontSize, span.fontSize);
    } else {
      yClusters.push({
        column: span.column,
        y: span.y,
        fontSize: span.fontSize,
        spans: [span],
      });
    }
  }

  const lines: VisualLine[] = [];

  for (const cluster of yClusters) {
    cluster.spans.sort((a, b) => a.x - b.x);

    let curr: VisualLine | null = null;
    for (const span of cluster.spans) {
      const text = normalizePdfText(span.str);
      if (!text.trim()) continue;

      if (!curr) {
        curr = {
          text: text.trimStart(),
          x: span.x,
          y: span.y,
          width: span.width,
          fontSize: span.fontSize,
          pageNumber: page.pageNumber,
          pageWidth: page.width,
        };
        continue;
      }

      const gap = span.x - (curr.x + curr.width);
      // Huge horizontal gap on the same Y-line indicates a separate margin/column block
      if (gap > curr.fontSize * 4.5) {
        const cleaned = curr.text.replace(/\s+/g, ' ').trim();
        if (cleaned) lines.push({ ...curr, text: cleaned });
        curr = {
          text: text.trimStart(),
          x: span.x,
          y: span.y,
          width: span.width,
          fontSize: span.fontSize,
          pageNumber: page.pageNumber,
          pageWidth: page.width,
        };
        continue;
      }

      const needsSpace =
        gap > Math.max(2, curr.fontSize * 0.28) &&
        !curr.text.endsWith(' ') &&
        !text.startsWith(' ');
      curr.text += (needsSpace ? ' ' : '') + text;
      curr.width = Math.max(curr.width, span.x + span.width - curr.x);
      curr.fontSize = Math.max(curr.fontSize, span.fontSize);
    }

    if (curr) {
      const cleaned = curr.text.replace(/\s+/g, ' ').trim();
      if (cleaned) lines.push({ ...curr, text: cleaned });
    }
  }

  return lines;
}

/**
 * Merges giant drop-cap initial letters (e.g. "W" + "hen in Rome...")
 * so they don't become 1-letter chapters or broken paragraphs.
 */
function mergeDropCaps(lines: VisualLine[], bodySize: number): VisualLine[] {
  const result: VisualLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const curr = lines[i];
    const next = lines[i + 1];
    const isDropCap =
      curr.text.length <= 2 &&
      /^[“"'A-Za-z]+$/.test(curr.text) &&
      curr.fontSize >= bodySize * 1.35 &&
      next &&
      next.pageNumber === curr.pageNumber &&
      Math.abs(next.y - curr.y) < curr.fontSize * 2.2;

    if (isDropCap) {
      const joinNoSpace = /[A-Za-z]$/.test(curr.text) && /^[a-z]/.test(next.text);
      next.text = curr.text + (joinNoSpace ? '' : ' ') + next.text;
      next.x = Math.min(curr.x, next.x);
      continue;
    }
    result.push(curr);
  }
  return result;
}

function findRepeatedMarginTexts(pages: RawPage[], pageLines: VisualLine[][]): Set<string> {
  const counts = new Map<string, number>();
  if (pages.length < 4) return new Set();

  pages.forEach((page, idx) => {
    const topLimit = page.height * 0.08;
    const bottomLimit = page.height * 0.92;
    const seenOnPage = new Set<string>();

    for (const line of pageLines[idx]) {
      if (line.y <= topLimit || line.y >= bottomLimit) {
        const normalized = line.text.replace(/\d+/g, '#').trim().toLowerCase();
        if (normalized && !seenOnPage.has(normalized)) {
          seenOnPage.add(normalized);
          counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
        }
      }
    }
  });

  const repeated = new Set<string>();
  const threshold = Math.max(3, Math.floor(pages.length * 0.3));
  for (const [key, count] of counts.entries()) {
    if (count >= threshold) repeated.add(key);
  }
  return repeated;
}

function isHeadingLine(line: VisualLine, bodySize: number): boolean {
  const text = line.text.trim();
  if (text.length < 3 || text.length > 90) return false;
  if (!/[a-zA-Z]{2,}/.test(text)) return false;
  if (DECORATIVE_ONLY_REGEX.test(text)) return false;

  if (STRICT_CHAPTER_REGEX.test(text) && text.length <= 65) return true;
  if (line.fontSize >= bodySize * 1.25 && text.length <= 75) return true;
  return false;
}

function endsWithTerminalPunctuation(text: string): boolean {
  return /[.!?…"”’'\])]$/.test(text);
}

function wordCount(blocks: ContentBlock[]): number {
  return blocks.reduce((sum, b) => sum + b.text.split(/\s+/).length, 0);
}

export function reflowPagesToChapters(pages: RawPage[]): Chapter[] {
  const bodySize = computeMedianFontSize(pages);
  const pageLines = pages.map((p) => mergeDropCaps(groupIntoLines(p), bodySize));
  const repeatedMargins = findRepeatedMarginTexts(pages, pageLines);

  const cleanLines: VisualLine[] = [];
  pages.forEach((page, idx) => {
    const topLimit = page.height * 0.08;
    const bottomLimit = page.height * 0.92;

    for (const line of pageLines[idx]) {
      if (DECORATIVE_ONLY_REGEX.test(line.text)) continue;

      const inMargin = line.y <= topLimit || line.y >= bottomLimit;
      if (inMargin) {
        if (PAGE_NUMBER_REGEX.test(line.text)) continue;
        const normalized = line.text.replace(/\d+/g, '#').trim().toLowerCase();
        if (repeatedMargins.has(normalized)) continue;
      }
      cleanLines.push(line);
    }
  });

  const blocks: ContentBlock[] = [];
  let currentPara = '';
  let paraPage = 1;
  let prevLine: VisualLine | null = null;
  let blockCounter = 0;

  const flushParagraph = () => {
    const trimmed = currentPara.replace(/\s+/g, ' ').trim();
    if (trimmed) {
      blocks.push({
        id: `blk-${++blockCounter}`,
        type: 'paragraph',
        text: trimmed,
        pageNumber: paraPage,
      });
    }
    currentPara = '';
  };

  for (const line of cleanLines) {
    if (isHeadingLine(line, bodySize)) {
      flushParagraph();
      const prevBlock = blocks[blocks.length - 1];
      // Merge consecutive heading lines (e.g. "LAW 1" + "NEVER OUTSHINE THE MASTER")
      if (prevBlock && prevBlock.type === 'heading' && prevBlock.text.length < 40) {
        prevBlock.text = `${prevBlock.text} — ${line.text}`;
      } else {
        blocks.push({
          id: `blk-${++blockCounter}`,
          type: 'heading',
          text: line.text,
          pageNumber: line.pageNumber,
        });
      }
      prevLine = null;
      continue;
    }

    if (!currentPara) {
      currentPara = line.text;
      paraPage = line.pageNumber;
      prevLine = line;
      continue;
    }

    const samePage = prevLine && prevLine.pageNumber === line.pageNumber;
    const deltaY = prevLine && samePage ? line.y - prevLine.y : 0;
    const bigVerticalGap = samePage && deltaY > line.fontSize * 1.7;
    const prevWasShortDialogue =
      prevLine &&
      prevLine.text.length >= 15 &&
      prevLine.width < line.pageWidth * 0.55 &&
      endsWithTerminalPunctuation(prevLine.text);

    if (bigVerticalGap || prevWasShortDialogue) {
      flushParagraph();
      currentPara = line.text;
      paraPage = line.pageNumber;
    } else if (/[a-zA-Z]-$/.test(currentPara) && /^[a-z]/.test(line.text)) {
      currentPara = currentPara.slice(0, -1) + line.text;
    } else {
      currentPara += ' ' + line.text;
    }

    prevLine = line;
  }
  flushParagraph();

  // Group blocks into chapters, merging tiny 1-2 word headings into the active chapter
  const chapters: Chapter[] = [];
  let activeChapter: Chapter | null = null;
  let chapterIdx = 0;

  for (const block of blocks) {
    if (block.type === 'heading') {
      if (activeChapter && wordCount(activeChapter.blocks) >= 30) {
        chapters.push(activeChapter);
        activeChapter = {
          id: `ch-${++chapterIdx}`,
          title: block.text,
          startPage: block.pageNumber,
          blocks: [block],
        };
      } else if (activeChapter) {
        // Too few words so far: keep this heading inside the current chapter
        activeChapter.blocks.push(block);
      } else {
        activeChapter = {
          id: `ch-${++chapterIdx}`,
          title: block.text,
          startPage: block.pageNumber,
          blocks: [block],
        };
      }
    } else {
      if (!activeChapter) {
        activeChapter = {
          id: `ch-${++chapterIdx}`,
          title: 'Start',
          startPage: block.pageNumber,
          blocks: [],
        };
      }
      activeChapter.blocks.push(block);
    }
  }

  if (activeChapter && activeChapter.blocks.length > 0) {
    chapters.push(activeChapter);
  }

  // Split very large unheaded chapters into ~90-block sections for smooth rendering
  const MAX_BLOCKS_PER_SECTION = 90;
  const chunkedChapters: Chapter[] = [];
  for (const ch of chapters) {
    if (ch.blocks.length <= MAX_BLOCKS_PER_SECTION) {
      chunkedChapters.push(ch);
      continue;
    }
    const partCount = Math.ceil(ch.blocks.length / MAX_BLOCKS_PER_SECTION);
    for (let i = 0; i < partCount; i++) {
      const slice = ch.blocks.slice(
        i * MAX_BLOCKS_PER_SECTION,
        (i + 1) * MAX_BLOCKS_PER_SECTION,
      );
      chunkedChapters.push({
        id: `${ch.id}-p${i + 1}`,
        title: `${ch.title} (Part ${i + 1}/${partCount})`,
        startPage: slice[0]?.pageNumber ?? ch.startPage,
        blocks: slice,
      });
    }
  }

  if (chunkedChapters.length === 0) {
    chunkedChapters.push({
      id: 'ch-1',
      title: 'Empty Document',
      startPage: 1,
      blocks: [
        {
          id: 'blk-empty',
          type: 'paragraph',
          text: 'No readable text could be extracted from this PDF.',
          pageNumber: 1,
        },
      ],
    });
  }

  return chunkedChapters;
}
