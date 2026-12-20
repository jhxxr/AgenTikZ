# 导入已有论文与 TikZ 配图

已有正文时用桌面版的 **导入已有论文**，不要用「新建论文 → 导入模板」。前者继续编辑原项目，后者保存可复用的模板。建议先做一份备份或提交一次版本记录。

## 选择项目和主稿

例如项目如下：

```text
bspc_tex/
├── BSPC_manuscript.tex
├── BSPC_manuscript.pdf
├── BSPC_manuscript.bbl
├── BSPC_manuscript_zh.tex
├── BSPC_highlights.tex
├── references.bib
└── figures/
    ├── fig_workflow.tex
    ├── fig_workflow.pdf
    ├── fig_workflow.png
    └── fig1_architecture.tikz
```

1. 按 `Ctrl/⌘ + O` → **导入已有论文**，选 `bspc_tex`，而不是 `figures`。也可粘贴目录路径，点「扫描目录」。扫描不运行 TeX、不改变源码，不要求现有稿件能够编译。
2. 检查「编译主文件」为 `BSPC_manuscript.tex`，另选投稿参考。识别依据包括文件名、文档类、目录和 `tikzpicture`，不是完整的 LaTeX 依赖分析。选择期刊不改变文档类、模板、配色或文献样式。
3. 点击「确认并打开论文」。项目配置写入 `agentikzfile/`，之后从最近项目打开即可。打开译稿或 Highlights 编辑时，「编译 PDF」仍编译已确认的主稿。要换入口，在论文左栏展开 **主稿与投稿 → 更换主文件或期刊**，重新扫描确认。
4. 如果有与主稿同名的 PDF，可先看旧版。它可能落后于源码；要双向定位或检查新排版，请手动编译。成功编译将更新项目中的主稿 PDF。内置引擎为 XeLaTeX（Tectonic），不能代替投稿系统指定的其他引擎。

## 编辑配图与插入论文

- 用 `Ctrl/⌘ + K` 搜索文件、图源或操作；同一份 `.tex` 的“论文文件”结果打开源码，“绘图画布”结果进入画布。方向键选择，回车打开。
- 用 `Alt + 1` / `Alt + 2` 切换论文和绘图。当前项目内保留论文标签页、光标、分屏比例和 PDF 阅读位置。`F8` 可暂时隐藏两侧面板，再按一次恢复。
- 论文区 `Ctrl/⌘ + Enter` 编译主稿；切到配图后也能从生成成功的提示直接返回并编译。重新编译时如有旧 PDF 会保留显示，失败时旧预览不代表本次编译成功。
- 在画布上点击后可用 `V` 选择、`N` 放置网络层、`E` 连线、`F` 查看全图，`Esc` 取消当前工具。这些单键不会抢占源码编辑器的输入。

### 从论文中的引用直接改图

主稿通过 `\input{sections/method}` 引入章节时，章节中的 `\includegraphics{figures/fig_workflow.pdf}` 可以关联到同目录的 `fig_workflow.tex`。使用 `\graphicspath{{figures/}}` 和短文件名也能匹配。正文里的 `\ref{fig:workflow}` 如果指向带唯一标签的单图环境，也可直达图源。

1. 按住 `Ctrl/⌘` 单击有下划线的图名或引用标签，或将光标放在引用行，点编辑器左下角「编辑此图」。
2. 在画布上修改，按需更新配图 PDF。点「返回正文」回到原来的引用位置；若从正文里的 `\ref` 进入，返回的是那句话，而不是插图命令。
3. 在「论文 → 配图」中可用标签、格式或文件名筛选，点行号定位引用，点眼睛预览同名 PDF、PNG 或 JPEG。插图窗口会提示已有引用；如确实要在同一章节插入第二次，需勾选「允许重复」。
4. PDF 预览栏的「待核对」会列出未找到成图、图源修改时间更新、未明确指定格式且有多个同名成图等情况。提示依据文件索引和修改时间，不代表已比对图像内容，也不会阻止编译或自动替换文件。

这里只解析主稿和通过静态 `\input`、`\include`、`\subfile` 引入的章节，最多补读 100 个已索引章节。不会执行宏；同名图源、多图共用标签、动态路径等无法唯一定位时，请从「配图」手动选择。「未识别到正文引用」不表示可以删除图源。

- **论文 → 配图 → 画布编辑**：编辑独立 `.tex` 或 `.tikz` 的原始源码，保留完整文档的导言区。画布和论文编辑器使用同一份内容，编辑自动保存，`Ctrl/⌘ + S` 可立即保存。若磁盘上的原文件被外部程序修改，保存会停止；请先复制未保存的修改，再对照磁盘版本处理。
- **已有 `\includegraphics`**：修改独立 `.tex` 后，在画布上方点「生成配图 PDF」或「更新配图 PDF」。同名 PDF 需要确认替换；编译失败保留原 PDF。再编译主稿即可，无需重新插图。不会自动更新 PNG，若论文引用 PNG，请单独更新它或改用 PDF。
- **需要新增引用**：点击图源旁的 PDF、PNG 或 JPG，核对目标章节、图注和标签后插入。不要用 `\input` 直接嵌入带有 `\documentclass` 的完整 `.tex`。对于可嵌入的 `.tikz` 片段，可在「插入配图」中选择「TikZ 可编辑图源」。
- **正文内联图**：含 TikZ 的正文不是独立图源，继续在论文源码里编辑。复杂宏可能只能在 TeX 精确对照中正确显示。

文件扫描跳过隐藏目录、构建目录、缓存、链接与 `.aux`、`.log`、`.blg` 等中间文件；不会删除这些文件。`.bbl` 和 `.bst` 在论文区只读，主稿旁的 `.bbl` 不会被「清理中间产物」移除。图源识别使用 UTF-8，单个 TeX 文件上限 4 MB，扫描 TeX 总量上限 32 MB。项目过大时请选择更具体的论文子目录。

## 按期刊核对投稿材料

以下是投稿前的提示，而不是自动合规检查。保持原项目结构；如果系统要求合并文件或移除子目录，请在另一个投稿副本中处理，并以当次作者指南为准。

| 官方指南 | 需要注意 |
| --- | --- |
| [BSPC](https://www.sciencedirect.com/journal/biomedical-signal-processing-and-control/publish/guide-for-authors) | 保留独立的主稿、Highlights 和 TikZ 图源，另备矢量 PDF。确认该刊当前对摘要、关键词、附件格式和提交阶段的具体要求。若使用生成式 AI 绘制示意图，请按 [Elsevier 政策](https://www.elsevier.com/about/policies-and-standards/generative-ai-policies-for-journals)在图注和总声明中披露。 |
| [Elsevier 通用 Highlights 建议](https://www.elsevier.com/en-gb/researcher/author/tools-and-resources/highlights) | 通用说明为 3–5 条，每条含空格最多 85 个字符，并指定 Word 格式。软件支持本地编辑 `.tex`，可显示 `\item` 条数和字符估算；不会展开宏或转换为 Word。请按最终文字和具体期刊要求复核。 |
| [IEEE Access](https://ieeeaccess.ieee.org/authors/submission-guidelines/) | 双栏、单倍行距；提交内容一致的可编辑源文件和 PDF，每个文件不超过 40 MB。 |
| [Springer Nature](https://www.springernature.com/gp/authors/campaigns/latex-author-support) | 按实际投稿系统整理文件、文献和图件。Snapp 要求 ZIP 和 pdfLaTeX；不要把本地 XeLaTeX 成功当作已通过系统验证。 |
| [PLOS ONE](https://journals.plos.org/plosone/s/latex) | 初投 PDF 中保留图注、表格和文献，图件单独提供；接收后按要求合并正文源码。 |
