import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, Eye, FileCode2, ImagePlus, Link2, PenTool, RefreshCw, X } from 'lucide-react';
import type { PaperFileItem, ProjectAssetItem } from '../../store/useProjectStore';
import { useProjectStore } from '../../store/useProjectStore';
import { editFigure, locateReference, openSource, useStudioStore } from '../../store/useStudioStore';
import type { reviewFigures, FigureLink } from '../../core/paper/figure-links';
import './FigureShelf.css';

const PaperPdfPreview = lazy(() => import('./PaperPdfPreview').then((module) => ({ default: module.PaperPdfPreview })));
const noop = () => {};
type Group = { source: PaperFileItem; graphics: ProjectAssetItem[] };

const Bitmap: React.FC<{ asset: ProjectAssetItem }> = ({ asset }) => {
  const [url, setUrl] = useState<string | null>();
  useEffect(() => {
    let active = true;
    void useProjectStore.getState().ensureAssetDataUrl(asset.relativePath)
      .then((data) => { if (active) setUrl(data); });
    return () => { active = false; };
  }, [asset]);
  if (url === undefined) return <p>正在读取图片…</p>;
  return url ? <img alt={asset.fileName} src={url} onError={() => setUrl(null)} /> :
    <p role="alert">无法预览此图片，请检查文件或大小是否超过 10 MB。</p>;
};

function FigurePreview({ group, initial, close }: { group: Group; initial: ProjectAssetItem; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const position = useRef({ zoom: 1, page: 1, progress: 0 });
  const [asset, setAsset] = useState(initial);
  const dir = useProjectStore((s) => s.projectDir);
  const dirty = useProjectStore((s) => s.paperDirtyFiles[group.source.relativePath]);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const stale = dirty || group.source.modifiedAt > asset.modifiedAt;
  return <dialog ref={dialog} className="paper-figure-preview" aria-modal="true" aria-label="查看已有配图"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === dialog.current) close(); }}>
    <div>
      <header>
        <span className="paper-truncate" title={asset.relativePath}>{asset.fileName}</span>
        <div role="group" aria-label="切换预览格式">
          {group.graphics.map((graphic) => <button key={graphic.relativePath} type="button" onClick={() => setAsset(graphic)}
            aria-pressed={graphic.relativePath === asset.relativePath}>{graphic.ext.toUpperCase()}</button>)}
        </div>
        <button type="button" aria-label="关闭配图预览" className="paper-icon-button" onClick={close}><X size={17} /></button>
      </header>
      <div className="figure-preview-media">
        {asset.ext === 'pdf' && dir ? <Suspense fallback={<p>正在打开 PDF…</p>}>
          <PaperPdfPreview projectDir={dir} pdfPath={asset.relativePath} position={position.current}
            onReadyChange={noop} onReverseSync={noop} />
        </Suspense> : <Bitmap key={asset.relativePath} asset={asset} />}
      </div>
      <footer>
        <span className={stale ? 'is-warning' : ''}>{stale ? '图源比成图新，预览可能不是最新版本。' : '预览磁盘上的文件，不会重新编译。'}</span>
        <button type="button" className="paper-secondary-button" onClick={() => { close(); void editFigure(group.source.relativePath); }}><PenTool size={13} />画布编辑</button>
        <button type="button" className="paper-compile-button" onClick={() => {
          dialog.current?.close();
          close();
          useProjectStore.getState().setInsertFigureModalOpen(true, { mode: 'external_graphic', relativePath: asset.relativePath });
        }}><ImagePlus size={14} />插入 {asset.ext.toUpperCase()}</button>
      </footer>
    </div>
  </dialog>;
}

function Usage({ link }: { link: FigureLink }) {
  const name = link.path.split('/').at(-1);
  return <button type="button" className="figure-usage" title={`定位到 ${link.path} 第 ${link.line} 行${link.output ? ` · ${link.output}` : ''}`}
    onClick={() => locateReference(link)}>
    <Link2 size={12} /><span className="paper-truncate">{link.label || name}</span>
    <b>{link.format}</b><span>第 {link.line} 行</span><ArrowUpRight size={12} />
  </button>;
}

export function FigureShelf({ items, pending, query }: { items: ReturnType<typeof reviewFigures>; pending: number; query: string }) {
  const scanning = useProjectStore((s) => s.isScanningAssets);
  const [preview, setPreview] = useState<{ group: Group; initial: ProjectAssetItem } | null>(null);
  const issuesOnly = useStudioStore((s) => s.reviewOnly);
  const issues = items.filter((item) => item.warnings.length).length;
  const shown = items.filter(({ group, uses, warnings }) => (!issuesOnly || warnings.length) &&
    [group.source.relativePath, ...uses.flatMap((link) => [link.label, link.format, link.path])]
      .some((value) => value?.toLowerCase().includes(query)));
  return <div className="figure-shelf">
    <div className="paper-section-heading">
      <span>TikZ 图源 · {items.length}</span>
      <div>
        {(issues > 0 || issuesOnly) && <button type="button" className="figure-issue-filter" aria-pressed={issuesOnly}
          onClick={() => useStudioStore.setState({ reviewOnly: !issuesOnly })} title="仅显示待核对的配图">
          {issuesOnly ? '显示全部' : `待核对 ${issues}`}</button>}
        <button type="button" className="paper-icon-button" title="刷新配图" disabled={scanning}
          onClick={() => void useProjectStore.getState().refreshPaperFiles()}><RefreshCw size={13} className={scanning ? 'animate-spin' : ''} /></button>
      </div>
    </div>
    {pending > 0 && <p className="figure-index-note">还有 {pending} 个章节未读取，引用统计可能不完整。</p>}
    {!shown.length && <p className="paper-nav-empty">{query ? '没有匹配的配图。' : issuesOnly ? '没有待核对的配图。' : '未找到独立 TikZ 图源。'}</p>}
    {shown.map(({ group, uses, warnings, primary }) => {
      const { source, graphics } = group;
      return <article key={source.relativePath} className="figure-item">
        <header>
          <button type="button" className="figure-item-file" title={`查看源码：${source.relativePath}`} onClick={() => openSource(source.relativePath)}>
            <FileCode2 size={14} /><span>{source.fileName}</span>
          </button>
          {primary && <button type="button" className="paper-icon-button" aria-label={`预览 ${primary.fileName}`} title="预览已有成图"
            onClick={() => setPreview({ group, initial: primary })}><Eye size={15} /></button>}
        </header>
        {!uses.length ? <p className="figure-no-link">未识别到正文引用</p> : <>
          <Usage link={uses[0]} />
          {uses.length > 1 && <details><summary>另有 {uses.length - 1} 处引用</summary>
            {uses.slice(1).map((link) => <Usage key={`${link.path}:${link.from}`} link={link} />)}
          </details>}
        </>}
        {warnings.length > 0 && <p className="figure-status"><AlertTriangle size={12} />{warnings.join(' · ')}</p>}
        <footer>
          <button type="button" onClick={() => void editFigure(source.relativePath, uses[0])}><PenTool size={12} />画布编辑</button>
          {graphics.map((asset) => <button key={asset.relativePath} type="button" title={`插入 ${asset.relativePath}`}
            onClick={() => useProjectStore.getState().setInsertFigureModalOpen(true, { mode: 'external_graphic', relativePath: asset.relativePath })}>
            <ImagePlus size={12} />{asset.ext.toUpperCase()}
          </button>)}
        </footer>
      </article>;
    })}
    {!!shown.length && <p className="figure-index-note">点击行号定位正文。按住 Ctrl / ⌘ 点击正文中带下划线的图名，可直接改图。</p>}
    {preview && <FigurePreview {...preview} close={() => setPreview(null)} />}
  </div>;
}
