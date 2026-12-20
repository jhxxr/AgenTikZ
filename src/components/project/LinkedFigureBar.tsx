import React, { useEffect, useState } from 'react';
import { ArrowLeft, FileText, Link2, Loader2 } from 'lucide-react';
import { isPaperCanvas, pairedGraphics } from '../../core/paper/existing-paper';
import { getPaperWorkspaceVersion, useProjectStore } from '../../store/useProjectStore';
import { compileManuscript, locateReference, openSource, useStudioStore } from '../../store/useStudioStore';
import { figureWarning } from '../../core/paper/figure-links';
import { useFigureLinks } from '../paper/useFigureLinks';

export const LinkedFigureBar: React.FC = () => {
  const path = useProjectStore((s) => s.activeCanvasFileName);
  const dir = useProjectStore((s) => s.projectDir);
  return dir && isPaperCanvas(path) ? <FigureSource key={`${dir}:${path}`} dir={dir} path={path} /> : null;
};

const FigureSource: React.FC<{ dir: string; path: string }> = ({ dir, path }) => {
  const file = useProjectStore((s) => s.paperFiles.find((item) => item.relativePath === path));
  const assets = useProjectStore((s) => s.assets);
  const saveError = useProjectStore((s) => s.saveStatus === 'error' && s.errorMessage);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const dirty = useProjectStore((s) => !!s.paperDirtyFiles[path]);
  useEffect(() => {
    if (dirty) { setNotice(null); setConfirming(false); }
  }, [dirty]);
  const index = useFigureLinks();
  const origin = useStudioStore((s) => s.referenceOrigin);
  const references = index.links.filter((link) => link.source === path);
  const link = references.find((item) => item.path === origin?.path && item.from === origin.from) ??
    references.find((item) => !item.mention);
  const hasBitmap = references.some((item) => /^(?:PNG|JPEG|JPG)$/.test(item.format));
  const usesPdf = references.some((item) => item.format === 'PDF');
  const warning = link && file ? figureWarning(link, file, assets, dirty) : null;
  const pdf = pairedGraphics(path, assets).find((asset) => asset.ext === 'pdf');
  const standalone = file?.documentClass && /\.tex$/i.test(path);
  const publish = async () => {
    if (busy) return;
    if (pdf && !confirming) { setConfirming(true); return; }
    const version = getPaperWorkspaceVersion();
    const project = useProjectStore.getState();
    const expectedContent = project.paperFileContents[path];
    const current = () => getPaperWorkspaceVersion() === version;
    setConfirming(false);
    setBusy(true);
    setNotice(null);
    try {
      if (!await project.saveActiveCanvasNow()) throw new Error('请先处理图源保存错误。');
      const { invoke } = await import('@tauri-apps/api/core');
      if (!current() || useProjectStore.getState().activeCanvasFileName !== path) return;
      if (useProjectStore.getState().paperFileContents[path] !== expectedContent) throw new Error('图源已变化，请重新编译。');
      const output = await invoke<string>('project_compile_figure', {
        projectDir: dir, relativePath: path, expectedContent, replace: confirming,
      });
      if (!current()) return;
      useProjectStore.setState((s) => ({ paperEditRevision: s.paperEditRevision + 1 }));
      await project.refreshProjectAssets();
      if (current() && useProjectStore.getState().paperFileContents[path] === expectedContent) {
        setNotice({ error: false, message: `已生成 ${output}。${usesPdf ? '请重新编译论文。' : ''}` });
      }
    } catch (error) {
      if (current()) setNotice({ error: true, message: String(error) });
    } finally { setBusy(false); }
  };
  return <div className="no-print border-b border-blue-100 bg-blue-50/70 px-3 py-1.5 text-xs text-blue-800">
    <div className="flex items-center gap-2">
      {link ? <button type="button" className="figure-return" title={`返回 ${link.path} 第 ${link.line} 行`}
        onClick={() => locateReference(link)}><ArrowLeft size={13} />返回正文 · {link.format}</button> : <Link2 size={13} className="shrink-0" />}
      <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" title={`在论文编辑器中查看 ${path}`} onClick={() => openSource(path)}>
        {confirming ? `将替换 ${pdf?.relativePath}` : path}
      </button>
      {confirming && <button type="button" onClick={() => setConfirming(false)}>取消</button>}
      {standalone && <button type="button" disabled={busy} onClick={() => void publish()}
        title="使用内置 TeX 引擎编译此图。仅更新同目录同名 PDF，不改动 PNG。"
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded border border-indigo-200 bg-white px-2 py-1 hover:bg-indigo-100 disabled:opacity-50">
        {busy ? <Loader2 size={12} className="animate-spin" /> : <FileText size={12} />}
        {busy ? '编译中…' : confirming ? '确认替换 PDF' : pdf ? '更新配图 PDF' : '生成配图 PDF'}
      </button>}
    </div>
    {!confirming && (hasBitmap || warning) && <p className="figure-link-warning" role="status">
      {warning && `${warning}。`}{hasBitmap && '正文引用了位图，更新 PDF 不会更新 PNG / JPEG。'}
    </p>}
    {(saveError || notice) && <div role={saveError || notice?.error ? 'alert' : 'status'}
      className={`mt-1 max-h-24 overflow-auto whitespace-pre-wrap break-words select-text ${saveError || notice?.error ? 'text-rose-700' : 'text-emerald-700'}`}>
      {saveError || notice?.message}
      {!saveError && notice && !notice.error && !dirty && (usesPdf || !link) && <button type="button" className="ml-2 font-medium text-blue-700 hover:underline"
        onClick={() => { if (link) locateReference(link); void compileManuscript(); }}>返回并编译论文 →</button>}
    </div>}
  </div>;
};
