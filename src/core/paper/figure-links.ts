import type { PaperFileItem, ProjectAssetItem } from '../../store/useProjectStore';
import { isManuscriptTarget } from './existing-paper';
import { manuscriptCode } from './figure-insertion';

export interface FigureLink {
  path: string; // manuscript path
  source: string; // editable figure path
  from: number;
  to: number;
  line: number;
  format: string;
  label?: string;
  command: string;
  output?: string;
  missing?: boolean;
  mention?: boolean;
}

export interface FigureIndex {
  links: FigureLink[];
  pending: string[];
}

const dirname = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const stripExt = (path: string) => path.replace(/\.(?:tex|tikz|png|pdf|jpe?g)$/i, '');
const extension = (path: string) => path.split('.').at(-1)!.toUpperCase();

// Never run TeX, expand macros, or use a reference as a filesystem path.
// All destinations must resolve to a unique member of the project index.
function literalPath(value: string) {
  if (!value || /[\\#%{}:\r\n]/.test(value) || value.startsWith('/')) return null;
  const parts = value.split('/').filter((part) => part !== '.' && part !== '');
  return parts.some((part) => part.startsWith('.')) ? null : parts.join('/');
}

function searchFolders(code: string) {
  const folders = new Set<string>();
  for (const group of code.matchAll(/\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/g)) {
    for (const path of group[1].matchAll(/\{([^{}]+)\}/g)) {
      const folder = literalPath(path[1].trim());
      if (folder) folders.add(`${folder}/`);
      if (folders.size >= 32) return [...folders];
    }
  }
  return [...folders];
}

function add<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const group = map.get(key);
  if (group) group.push(value);
  else map.set(key, [value]);
}

/** Literal project references, not a TeX interpreter. Offsets are in CodeMirror's LF text. */
export function buildFigureIndex(
  files: PaperFileItem[], assets: ProjectAssetItem[], buffers: Record<string, string>, main: string,
): FigureIndex {
  const links: FigureLink[] = [];
  const pending: string[] = [];
  const sources = new Set<string>();
  const chapters = new Set<string>();
  const stems = new Map<string, string[]>();
  const outputs = new Map<string, string[]>();
  for (const file of files) {
    if (file.role === 'figure') {
      sources.add(file.relativePath);
      add(stems, stripExt(file.relativePath), file.relativePath);
    } else if (isManuscriptTarget(file)) chapters.add(file.relativePath);
  }
  if (!sources.size || !chapters.has(main)) return { links, pending };
  for (const asset of assets) {
    if (/\.(png|pdf|jpe?g)$/i.test(asset.relativePath)) add(outputs, stripExt(asset.relativePath), asset.relativePath);
  }
  const base = dirname(main);
  const queue = new Set([main]);
  const definitions = new Map<string, FigureLink | null>();
  const mentions: Array<Pick<FigureLink, 'path' | 'from' | 'to' | 'line'> & { label: string }> = [];
  let inherited: string[] = [];
  for (const path of queue) {
    if (typeof buffers[path] !== 'string') { pending.push(path); continue; }
    const code = manuscriptCode(buffers[path].replace(/\r\n?/g, '\n'));
    if (path === main) inherited = searchFolders(code);
    const folders = path === main ? inherited : [...inherited, ...searchFolders(code)];
    const graphicDirs = [...new Set([base, '', ...folders.flatMap((folder) => [base + folder, folder])])];
    let frame: { labels: string[]; figures: FigureLink[]; count: number } | undefined;
    let line = 1;
    let cursor = 0;
    const commands = /\\(begin|end)\s*\{figure\*?\}|\\(includegraphics|input|include|subfile|label|ref|autoref|[cC]ref|pageref)\*?\s*(?:\[[^\]]*\]\s*)?\{\s*(?:\\detokenize\{([^{}]*)\}|([^{}]*))\s*\}|\\end\s*\{document\}/g;
    for (const match of code.matchAll(commands)) {
      if (!match[1] && !match[2]) break;
      if (match[1] === 'begin') { frame = { labels: [], figures: [], count: 0 }; continue; }
      if (match[1] === 'end') {
        if (frame && frame.count === 1 && frame.figures.length === 1) {
          const link = frame.figures[0];
          link.label = frame.labels[0];
          for (const label of frame.labels) definitions.set(label, definitions.has(label) ? null : link);
        }
        frame = undefined;
        continue;
      }
      const cmd = match[2];
      const value = (match[3] ?? match[4]).trim();
      if (!value) continue;
      const from = match.index! + match[0].lastIndexOf(value);
      while (cursor < from) if (code[cursor++] === '\n') line++;
      const location = { path, from, to: from + value.length, line };
      if (cmd === 'label') { frame?.labels.push(value); continue; }
      if (cmd.endsWith('ref')) { mentions.push({ ...location, label: value }); continue; }
      const graphic = cmd === 'includegraphics';
      const literal = literalPath(value);
      if (frame && graphic) frame.count++;
      if (!literal) continue;
      if (!graphic) {
        const rel = /\.(tex|tikz)$/i.test(literal) ? literal : `${literal}.tex`;
        const found = [...new Set([base + rel, rel])].filter((p) => chapters.has(p) || sources.has(p));
        if (found.length !== 1) continue;
        const target = found[0];
        if (chapters.has(target)) { queue.add(target); continue; }
        const link = { ...location, command: match[0], source: target, format: extension(target) };
        links.push(link);
        if (frame) { frame.count++; frame.figures.push(link); }
        continue;
      }
      const explicit = /\.(?:png|pdf|jpe?g)$/i.test(literal);
      const candidates = graphicDirs.map((dir) => dir + (explicit ? stripExt(literal) : literal))
        .filter((stem) => stems.has(stem) || outputs.has(stem));
      if (candidates.length !== 1) continue;
      const stem = candidates[0];
      const source = stems.get(stem);
      if (!source || source.length !== 1) continue;
      const available = outputs.get(stem) ?? [];
      const output = explicit ? stem + literal.slice(stripExt(literal).length) : available.length === 1 ? available[0] : undefined;
      // If both PNG and PDF exist, do not claim to know the engine's extension order.
      const link: FigureLink = {
        ...location, command: match[0], source: source[0], output, format: output ? extension(output) : '自动',
        missing: output ? !available.includes(output) : available.length === 0,
      };
      links.push(link);
      frame?.figures.push(link);
    }
  }
  for (const mention of mentions) {
    const target = definitions.get(mention.label);
    if (target) links.push({ ...target, ...mention, mention: true });
  }
  return { links, pending };
}

export function figureWarning(link: FigureLink, source: PaperFileItem, assets: ProjectAssetItem[], dirty: boolean) {
  if (link.missing) return `未找到${link.format === '自动' ? '同名图片' : `引用的 ${link.format}`}`;
  if (!link.output) return link.format === '自动' ? '未指定扩展名，需核对实际格式' : null;
  const output = assets.find((asset) => asset.relativePath === link.output);
  if (!output?.sizeBytes) return `${link.format} 文件为空或不可用`;
  if (dirty || (output.modifiedAt > 0 && source.modifiedAt > output.modifiedAt)) return `${link.format} 可能已过期`;
  return null;
}

export function reviewFigures(
  groups: Array<{ source: PaperFileItem; graphics: ProjectAssetItem[] }>,
  index: FigureIndex,
  dirty: Record<string, boolean>,
) {
  const bySource = new Map<string, FigureLink[]>();
  for (const link of index.links) {
    if (!link.mention) add(bySource, link.source, link);
  }
  return groups.map((group) => {
    const { source, graphics } = group;
    const uses = bySource.get(source.relativePath) ?? [];
    const warnings = [...new Set(uses.map((link) =>
      figureWarning(link, source, graphics, !!dirty[source.relativePath])).filter((item) => item !== null))];
    const primary = graphics.find((asset) => uses.some((link) => link.output === asset.relativePath)) ?? graphics[0];
    return { group, uses, warnings, primary };
  });
}
