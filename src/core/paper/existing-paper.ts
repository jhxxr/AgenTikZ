import type { CanvasFileSummary, PaperFileItem, ProjectAssetItem } from '../../store/useProjectStore';
import { isPaperFilePath } from '../../types/project-agent';
import { canInsertGraphic, canvasFigurePath, manuscriptCode } from './figure-insertion';

export const journalGuides = {
  general: {
    name: '通用 LaTeX',
    note: '保留本地目录结构。投稿前核对主稿、文献库、图片与期刊要求的附加材料。',
    url: '',
  },
  bspc: {
    name: 'BSPC · Biomedical Signal Processing and Control',
    note: '保留 .tex 主稿和独立 TikZ 图源，另备矢量 PDF。按 Elsevier 通用说明准备 Highlights：3–5 条，每条含空格 ≤85 字符。请按 BSPC 当前指南核对提交阶段、文件格式、摘要与关键词要求。如使用生成式 AI 绘制示意图，需在图注和总声明中披露。',
    url: 'https://www.sciencedirect.com/journal/biomedical-signal-processing-and-control/publish/guide-for-authors',
  },
  elsevier: {
    name: 'Elsevier · 通用参考',
    note: '如需 Highlights，通常准备 3–5 条，每条含空格不超过 85 字符。通用指南要求 Word 文件，具体以所投期刊为准。',
    url: 'https://www.elsevier.com/en-gb/researcher/author/tools-and-resources/highlights',
  },
  springer: {
    name: 'Springer Nature · LaTeX',
    note: '上传时准备单层目录的副本，调整图路径并核对 .bib / .bst 或 .bbl。Snapp 需提交可由 pdfLaTeX 编译的 ZIP，请另行验证。',
    url: 'https://www.springernature.com/gp/authors/campaigns/latex-author-support',
  },
  'ieee-access': {
    name: 'IEEE Access',
    note: '用 IEEE Access 双栏单倍行距模板，投稿时同时提交内容一致的源文件和 PDF，每个文件不超过 40 MB。',
    url: 'https://ieeeaccess.ieee.org/authors/submission-guidelines/',
  },
  'plos-one': {
    name: 'PLOS ONE',
    note: '初投 PDF 保留图注、表格与参考文献，不嵌入图片，图件单独上传。接收后提交源码时，将多份正文合并为一个 .tex。',
    url: 'https://journals.plos.org/plosone/s/latex',
  },
};

export type Journal = keyof typeof journalGuides;
export interface PaperChoice { mainFile: string; journal: Journal }
export interface ImportedPaper extends PaperChoice { mainPdf?: string | null }
export interface PaperScan {
  files: PaperFileItem[];
  assets: ProjectAssetItem[];
  mainFile: string;
  journal?: Journal | null;
}

export const roleNames = {
  manuscript: '独立文稿', highlights: 'Highlights', translation: '译稿', cover: '投稿信',
  supplement: '补充材料', figure: 'TikZ', section: '章节', unreadable: '无法读取',
};
export type PaperRole = keyof typeof roleNames;

/** Only count literal list items. Macros are not expanded, so this is an estimate, not validation. */
export function highlightLengths(source: string) {
  const code = manuscriptCode(source);
  return Array.from(code.matchAll(/\\item\b(?:\s*\[[^\]]*\])?([\s\S]*?)(?=\\item\b|\\end\s*\{|$)/g),
    (match) => [...match[1].trim().replace(/\s+/g, ' ')].length);
}

export function guessJournal(main?: PaperFileItem): Journal {
  const name = main?.relativePath.toLowerCase() ?? '';
  const cls = main?.documentClass?.toLowerCase();
  if (/(?:^|[./_-])bspc(?:[./_-]|$)/.test(name)) return 'bspc';
  if (cls === 'elsarticle' || cls === 'cas-sc' || cls === 'cas-dc') return 'elsevier';
  if (cls === 'sn-jnl' || cls === 'svjour3') return 'springer';
  if (cls === 'ieeeaccess') return 'ieee-access';
  return 'general';
}

export function canBeMain(file: PaperFileItem) {
  return /\.tex$/i.test(file.relativePath) && file.role !== 'unreadable' && file.role !== 'figure';
}

export function isManuscriptTarget(file: PaperFileItem) {
  return (file.category === 'main' || file.category === 'section') &&
    /\.tex$/i.test(file.relativePath) && !file.relativePath.startsWith('agentikzfile/');
}

/** A linked canvas uses the project's actual relative path, never a synthetic .canvas.json. */
export function isPaperCanvas(path: string) {
  return /\.(tex|tikz)$/i.test(path) && isPaperFilePath(path);
}

export function withPaperCanvases(canvases: CanvasFileSummary[], files: PaperFileItem[]): CanvasFileSummary[] {
  const managed = canvases.filter((item) => !isPaperCanvas(item.fileName));
  const mirrors = new Set(managed.map((item) => `figures/${item.fileName.replace(/\.canvas\.json$/i, '')}.tikz`));
  const linked = files.filter((file) => file.role === 'figure' && isPaperCanvas(file.relativePath) &&
    !mirrors.has(file.relativePath)).map((file) => ({
    fileName: file.relativePath, name: file.fileName, updatedAt: file.modifiedAt, sizeBytes: file.sizeBytes,
  }));
  return [...managed, ...linked];
}

export function drawingPath(fileName: string) {
  return isPaperCanvas(fileName) ? fileName : canvasFigurePath(fileName);
}

export function pairedGraphics(source: string, assets: ProjectAssetItem[]) {
  const stem = source.replace(/\.(tex|tikz)$/i, '');
  return assets.filter((asset) => canInsertGraphic(asset.relativePath) &&
    asset.relativePath.replace(/\.[^.]+$/, '') === stem)
    .sort((a, b) => Number(b.ext === 'pdf') - Number(a.ext === 'pdf'));
}

export function sourceGroups(files: PaperFileItem[], assets: ProjectAssetItem[]) {
  return files.filter((file) => file.role === 'figure').map((source) => ({
    source, graphics: pairedGraphics(source.relativePath, assets),
  }));
}
