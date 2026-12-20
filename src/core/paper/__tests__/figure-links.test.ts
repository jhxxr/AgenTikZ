import { describe, expect, it } from 'vitest';
import type { PaperFileItem, ProjectAssetItem } from '../../../store/useProjectStore';
import { buildFigureIndex, figureWarning, reviewFigures } from '../figure-links';

const file = (relativePath: string, category: PaperFileItem['category']): PaperFileItem => ({
  relativePath, category, fileName: relativePath.split('/').at(-1)!, modifiedAt: 10, sizeBytes: 100,
  role: category === 'figure_tikz' ? 'figure' : undefined,
});
const asset = (relativePath: string): ProjectAssetItem => ({
  relativePath, fileName: relativePath.split('/').at(-1)!, ext: relativePath.split('.').at(-1)!,
  modifiedAt: 20, sizeBytes: 1024, folder: 'figures',
});
const main = 'BSPC_manuscript.tex';
const chapter = 'sec/method.tex';
const diagram = file('figures/fig_model.tex', 'figure_tikz');
const files = [
  file(main, 'main'), file(chapter, 'section'), diagram, file('figures/fig_data.tikz', 'figure_tikz'),
  file('BSPC_manuscript_zh.tex', 'support'), file('BSPC_highlights.tex', 'support'),
];
const pdf = asset('figures/fig_model.pdf');
const png = asset('figures/fig_model.png');
const index = (text: string, assets = [pdf, png]) => buildFigureIndex(files, assets, { [main]: text }, main);

describe('paper ↔ drawing navigation', () => {
  it('resolves an included chapter and its cross-reference, including CRLF and optional arguments', () => {
    const source = String.raw`\graphicspath{{./figures/}}
See \ref{fig:model} and \autoref{fig:model}.
\input{sec/method}`;
    const method = String.raw`\section{Method}
\begin{figure*}
\includegraphics*[width=.9\linewidth]{\detokenize{fig_model.pdf}}
\caption{Model.}\label{fig:model}
\end{figure*}
\input{BSPC_manuscript}`;
    expect(index(source).pending).toEqual([chapter]);
    const { links, pending } = buildFigureIndex(files, [pdf, png], {
      [main]: source, [chapter]: method.replace(/\n/g, '\r\n'),
      'BSPC_manuscript_zh.tex': method, 'BSPC_highlights.tex': method,
    }, main);
    expect(pending).toEqual([]);
    expect(links).toHaveLength(3);
    expect(links[0]).toMatchObject({ path: chapter, line: 3, format: 'PDF', source: diagram.relativePath, label: 'fig:model' });
    expect(method.slice(links[0].from, links[0].to)).toBe('fig_model.pdf');
    for (const link of links.slice(1)) {
      expect(link).toMatchObject({ mention: true, path: main, line: 2, source: diagram.relativePath });
      expect(source.slice(link.from, link.to)).toBe('fig:model');
    }
  });

  it('skips comments, literal examples, dynamic commands, out-of-project paths and material after the document', () => {
    const source = String.raw`% \includegraphics{figures/fig_model.pdf}
\verb|\includegraphics{figures/fig_model.png}|
\begin{verbatim}\includegraphics{figures/fig_model.pdf}\end{verbatim}
\includegraphics{\figdir/fig_model.pdf}
\input{../outside}
\input{BSPC_highlights}
\input{figures/fig_data.tikz}
\end{document}
\includegraphics{figures/fig_model.pdf}`;
    const { links, pending } = index(source);
    expect(pending).toEqual([]);
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ format: 'TIKZ', source: 'figures/fig_data.tikz', line: 7 });
  });

  it('never guesses an ambiguous basename or a multi-panel label', () => {
    const ambiguous = [...files, file('other/fig_model.tex', 'figure_tikz')];
    const source = String.raw`\graphicspath{{figures/}{other/}}\includegraphics{fig_model.pdf}`;
    expect(buildFigureIndex(ambiguous, [pdf], { [main]: source }, main).links).toEqual([]);
    const multiple = index(String.raw`\begin{figure}
\includegraphics{figures/fig_model.pdf}
\includegraphics{figures/fig_model.png}
\label{fig:both}\end{figure}
See \ref{fig:both}.`);
    expect(multiple.links.map((link) => link.format)).toEqual(['PDF', 'PNG']);
  });

  it('distinguishes unresolved format, missing, stale and unsaved output without changing the source', () => {
    const implicit = String.raw`\includegraphics{figures/fig_model}`;
    const link = index(implicit).links[0];
    expect(link.format).toBe('自动');
    expect(figureWarning(link, diagram, [pdf, png], false)).toContain('未指定');
    expect(index(implicit, [png]).links[0]).toMatchObject({ output: png.relativePath, format: 'PNG' });
    const missing = index(String.raw`\includegraphics{figures/fig_model.pdf}`, [png]).links[0];
    expect(figureWarning(missing, diagram, [png], false)).toContain('未找到');
    const resolved = index(implicit, [pdf]).links[0];
    expect(figureWarning(resolved, diagram, [pdf], false)).toBeNull();
    expect(figureWarning(resolved, diagram, [pdf], true)).toContain('过期');
    expect(figureWarning(resolved, { ...diagram, modifiedAt: 30 }, [pdf], false)).toContain('过期');
  });

  it('previews the referenced format and reports one issue per output rather than per mention', () => {
    const refs = index(String.raw`\begin{figure}
\includegraphics{figures/fig_model.png}
\label{fig:model}
\end{figure}
\ref{fig:model} and \ref{fig:model}.`);
    const items = reviewFigures([{ source: diagram, graphics: [pdf, png] }], refs, { [diagram.relativePath]: true });
    expect(items[0].uses).toHaveLength(1);
    expect(items[0].primary).toBe(png);
    expect(items[0].warnings).toEqual(['PNG 可能已过期']);
  });
});
