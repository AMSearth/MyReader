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

const CHAPTER_REGEX = /^(chapter|prologue|epilogue|interlude|part|book)\b[\s:.\-—]*\d*/i;
const PAGE_NUMBER_REGEX = /^(page\s*)?[-–—]?\s*\d{1,4}\s*[-–—]?$/i;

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

interface OrderedSpan extends RawSpan {
  column: number;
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
    leftCount >= 6 &&
    rightCount >= 6 &&
    crossingCount < (leftCount + rightCount) * 0.15;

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
  const lines: Array<VisualLine & { column: number }> = [];

  for (const span of ordered) {
    const text = span.str;
    if (!text.trim()) continue;

    const last = lines[lines.length - 1];
    const gap = last ? span.x - (last.x + last.width) : 0;
    const sameLine =
      last &&
      last.column === span.column &&
      Math.abs(span.y - last.y) <= Math.max(4, last.fontSize * 0.45) &&
      span.x >= last.x - 10 &&
      gap < last.fontSize * 4;

    if (sameLine) {
      const needsSpace =
        gap > last.fontSize * 0.18 &&
        !last.text.endsWith(' ') &&
        !text.startsWith(' ');
      last.text += (needsSpace ? ' ' : '') + text;
      last.width = Math.max(last.width, span.x + span.width - last.x);
      last.fontSize = Math.max(last.fontSize, span.fontSize);
    } else {
      lines.push({
        text: text.trimStart(),
        x: span.x,
        y: span.y,
        width: span.width,
        fontSize: span.fontSize,
        pageNumber: page.pageNumber,
        pageWidth: page.width,
        column: span.column,
      });
    }
  }

  return lines.map((l) => ({ ...l, text: l.text.trim() })).filter((l) => l.text.length > 0);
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
  if (line.text.length > 100) return false;
  if (line.fontSize >= bodySize * 1.2) return true;
  if (CHAPTER_REGEX.test(line.text) && line.text.length <= 60) return true;
  return false;
}

function endsWithTerminalPunctuation(text: string): boolean {
  return /[.!?…"”’'\])]$/.test(text);
}

export function reflowPagesToChapters(pages: RawPage[]): Chapter[] {
  const bodySize = computeMedianFontSize(pages);
  const pageLines = pages.map(groupIntoLines);
  const repeatedMargins = findRepeatedMarginTexts(pages, pageLines);

  const cleanLines: VisualLine[] = [];
  pages.forEach((page, idx) => {
    const topLimit = page.height * 0.08;
    const bottomLimit = page.height * 0.92;

    for (const line of pageLines[idx]) {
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
    const trimmed = currentPara.trim();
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
      blocks.push({
        id: `blk-${++blockCounter}`,
        type: 'heading',
        text: line.text,
        pageNumber: line.pageNumber,
      });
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
    const bigVerticalGap = samePage && deltaY > line.fontSize * 1.6;
    const prevWasShortDialogue =
      prevLine &&
      prevLine.width < line.pageWidth * 0.62 &&
      endsWithTerminalPunctuation(prevLine.text);

    if (bigVerticalGap || prevWasShortDialogue) {
      flushParagraph();
      currentPara = line.text;
      paraPage = line.pageNumber;
    } else if (/[a-zA-Z]-$/.test(currentPara) && /^[a-z]/.test(line.text)) {
      // Rejoin hyphenated word broken across lines
      currentPara = currentPara.slice(0, -1) + line.text;
    } else {
      currentPara += ' ' + line.text;
    }

    prevLine = line;
  }
  flushParagraph();

  // Group blocks into chapters
  const chapters: Chapter[] = [];
  let activeChapter: Chapter | null = null;
  let chapterIdx = 0;

  for (const block of blocks) {
    if (block.type === 'heading') {
      if (activeChapter && activeChapter.blocks.length > 0) {
        chapters.push(activeChapter);
      }
      activeChapter = {
        id: `ch-${++chapterIdx}`,
        title: block.text,
        startPage: block.pageNumber,
        blocks: [block],
      };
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

  // Split very large unheaded chapters into ~90-block sections for smooth DOM rendering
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
