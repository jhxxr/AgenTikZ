import React, { useState } from 'react';
import { BookOpen, Check, Copy, FileText, Info, PenTool } from 'lucide-react';
import {
  canBeMain, journalGuides, roleNames, sourceGroups,
  type Journal, type PaperChoice, type PaperScan,
} from '../../core/paper/existing-paper';

export const JournalNote: React.FC<{ journal: Journal }> = ({ journal }) => {
  const guide = journalGuides[journal] ?? journalGuides.general;
  const [copied, setCopied] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  return <div className="paper-journal-note">
    <p>{guide.note}</p>
    {guide.url && <button type="button" title={guide.url} onClick={async () => {
      try {
        await navigator.clipboard.writeText(guide.url);
        setCopied(true);
      } catch { setShowUrl(true); }
    }}>{copied ? <Check size={12} /> : <Copy size={12} />}{copied ? '已复制指南地址' : '复制官方指南链接'}</button>}
    {showUrl && <small>{guide.url}</small>}
  </div>;
};

export const ExistingPaperReview: React.FC<{
  scan: PaperScan; choice: PaperChoice; onChange: (choice: PaperChoice) => void;
}> = ({ scan, choice, onChange }) => {
  const { files, assets } = scan;
  const selectable = files.filter(canBeMain);
  const main = selectable.find((file) => file.relativePath === choice.mainFile);
  const figures = sourceGroups(files, assets);
  const secondary = selectable.filter((file) => file !== main && file.role !== 'section');
  const bibliography = files.filter((file) => file.category === 'bib' || /\.bst$/i.test(file.relativePath));
  const unreadable = files.filter((file) => file.role === 'unreadable');
  const highlights = secondary.find((file) => file.role === 'highlights');
  const showHighlights = ['bspc', 'elsevier'].includes(choice.journal);
  return <div className="paper-import-review">
    {selectable.length ? <>
      <div className="paper-import-selectors">
        <label>编译主文件
          <select value={choice.mainFile} title={choice.mainFile} onChange={(event) => onChange({ ...choice, mainFile: event.target.value })}>
            <option value="" disabled>未自动确定，请指定 .tex</option>
            {selectable.map((file) => <option key={file.relativePath} value={file.relativePath}>
              {file.relativePath} {file.relativePath === scan.mainFile ? '· 首选' : file.role && `· ${roleNames[file.role]}`}
            </option>)}
          </select>
        </label>
        <label>投稿参考（不更改模板）
          <select value={choice.journal} onChange={(event) => onChange({ ...choice, journal: event.target.value as Journal })}>
            {Object.entries(journalGuides).map(([key, guide]) => <option key={key} value={key}>{guide.name}</option>)}
          </select>
        </label>
      </div>
      {main && main.role !== 'manuscript' && <p className="paper-import-warning" role="status">
        已选文件识别为{main.role && roleNames[main.role]}，请确认这是要编译的主稿。
      </p>}
    </> : <p className="paper-import-warning" role="alert">没有可用的主稿 .tex。请选择包含论文正文的上级目录，而不是单独的配图文件夹。</p>}
    {unreadable.length > 0 && <p className="paper-import-warning" role="alert">未识别 {unreadable.map((file) => file.relativePath).join('、')}，请检查 UTF-8 编码、读取权限和 4 MB 大小限制。</p>}
    <div className="paper-import-summary">
      <details open={secondary.length > 0 && secondary.length <= 3}>
        <summary><FileText size={14} />其他文稿与附件 <b>{secondary.length}</b></summary>
        {secondary.map((file) => <div key={file.relativePath}><span>{file.relativePath}</span><em>{file.role && roleNames[file.role]}</em></div>)}
      </details>
      <details open={figures.length > 0 && figures.length <= 5 && (typeof window === 'undefined' || window.innerHeight >= 800)}>
        <summary><PenTool size={14} />TikZ 图源 <b>{figures.length}</b><small>{assets.length} 个图片文件</small></summary>
        {figures.map(({ source, graphics }) => <div key={source.relativePath}>
          <span>{source.relativePath}</span>
          {graphics.map((file) => <em key={file.relativePath}>{file.ext.toUpperCase()}</em>)}
        </div>)}
      </details>
      <details>
        <summary><BookOpen size={14} />参考文献 <b>{bibliography.length}</b>
          <small>{bibliography.some((item) => /\.bib$/i.test(item.relativePath)) ? '已找到 .bib' :
            bibliography.some((item) => /\.bbl$/i.test(item.relativePath)) ? '保留 .bbl，未找到 .bib' : '未找到 .bib / .bbl，可能已嵌入正文'}</small>
        </summary>
        {bibliography.map((file) => <div key={file.relativePath}><span>{file.relativePath}</span></div>)}
      </details>
    </div>
    {showHighlights && <p className="paper-import-highlight">{highlights
      ? '已识别独立 Highlights 源码，打开后可查看条数与字符估算。'
      : choice.journal === 'bspc' ? '未识别到独立 Highlights 源码，请在投稿前备好可编辑文件。' : '未识别到单独的 Highlights 源码，请核对投稿要求。'}</p>}
    <JournalNote key={choice.journal} journal={choice.journal} />
    <p className="paper-import-notice"><Info size={14} />确认时只在 agentikzfile/ 中记录项目，不自动编译。编辑前建议先备份。</p>
  </div>;
};
