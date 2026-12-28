export type BlockType = 'heading' | 'paragraph';

export interface ContentBlock {
  id: string;
  type: BlockType;
  text: string;
  pageNumber: number;
}

export interface Chapter {
  id: string;
  title: string;
  startPage: number;
  blocks: ContentBlock[];
}

export interface ParsedBook {
  id: string;
  title: string;
  fileName: string;
  totalPages: number;
  usedOcr: boolean;
  addedAt: number;
  chapters: Chapter[];
}

export interface BookMeta {
  id: string;
  title: string;
  fileName: string;
  totalPages: number;
  usedOcr: boolean;
  addedAt: number;
  chapterCount: number;
}

export type ReaderTheme = 'light' | 'sepia' | 'dark' | 'oled';

export interface ReaderSettings {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  maxWidth: number;
  textAlign: 'left' | 'justify';
  theme: ReaderTheme;
  customFonts: string[];
}

export interface ReadingProgress {
  chapterIndex: number;
  blockIndex: number;
  updatedAt: number;
}

export interface ParseProgress {
  currentPage: number;
  totalPages: number;
  stage: 'extracting' | 'ocr' | 'reflowing';
}
