//! Opt-in, in-place manuscript import. Inspection never creates workspace
//! directories, compiles TeX, or sends manuscript contents over IPC.
use super::{
    classify_paper_file, should_skip_dir, write_paper_marker, PaperFileItem, PaperMarker,
    ProjectAssetItem, AGENTIKZ_FOLDER_NAME, PAPER_MARKER_FILE, PROJECT_META_FILE,
};
use crate::templates::is_link;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::Path;
use std::sync::LazyLock;
use std::time::UNIX_EPOCH;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperChoice {
    main_file: String,
    journal: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaperScan {
    pub files: Vec<PaperFileItem>,
    pub assets: Vec<ProjectAssetItem>,
    pub main_file: String,
    pub main_pdf: Option<String>,
    pub journal: Option<String>,
}

fn check_storage(root: &Path) -> Result<(), String> {
    let dir = root.join(AGENTIKZ_FOLDER_NAME);
    for path in [
        &dir,
        &dir.join("export"),
        &dir.join(PAPER_MARKER_FILE),
        &dir.join(PROJECT_META_FILE),
    ] {
        match fs::symlink_metadata(path) {
            Ok(meta) if is_link(&meta) => {
                return Err(format!("项目配置不能是链接：{}", path.display()))
            }
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    Ok(())
}

fn marker(root: &Path) -> Result<PaperMarker, String> {
    check_storage(root)?;
    let path = root.join(AGENTIKZ_FOLDER_NAME).join(PAPER_MARKER_FILE);
    if !path.exists() {
        return Ok(PaperMarker::default());
    }
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > 1024 * 1024 {
        return Err("论文配置文件过大，请检查 agentikzfile/paper.json。".into());
    }
    let text = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| format!("论文配置无法读取，未覆盖原文件：{e}"))
}

fn figure_folder(path: &str) -> bool {
    path.split('/').any(|part| {
        matches!(
            part,
            "figures"
                | "figs"
                | "fig"
                | "figure"
                | "images"
                | "graphics"
                | "plots"
                | "tikz"
                | "配图"
                | "图片"
        )
    })
}

fn classify_tex(path: &str, source: &str) -> (&'static str, Option<String>) {
    static COMMENT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(\\[\\%])|%[^\r\n]*").unwrap());
    static LITERAL: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?s)\\begin\s*\{(?:verbatim\*?|lstlisting|minted)\}.*?\\end\s*\{(?:verbatim\*?|lstlisting|minted)\}").unwrap()
    });
    static CLASS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"\\documentclass\s*(?:\[[^\]]*\]\s*)?\{\s*([^{}\s]{1,100})\s*\}").unwrap()
    });
    static PICTURE: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\\begin\s*\{tikzpicture\}").unwrap());
    static FIG_NAME: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"^(?:fig(?:ure)?|plot|tikz)(?:\d|[._-])").unwrap());
    static COVER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?:^|[._-])cover(?:letter|[._-])").unwrap());
    static TRANSLATION: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"(?:^|[._-])(?:zh(?:[-_]cn)?|cn|chs|chinese|translation)(?:[._-]|$)|中文|译文")
            .unwrap()
    });
    let code = COMMENT.replace_all(source, "$1");
    let code = LITERAL.replace_all(&code, "");
    let class = CLASS.captures(&code).map(|c| c[1].to_string());
    let name = path.rsplit('/').next().unwrap_or(path);
    let role = if PICTURE.is_match(&code)
        && (path.ends_with(".tikz")
            || code.trim_start().starts_with(r"\begin{tikzpicture}")
            || class.as_deref() == Some("standalone")
            || figure_folder(path)
            || FIG_NAME.is_match(name))
    {
        "figure"
    } else if name.contains("highlight") || name.contains("亮点") {
        "highlights"
    } else if COVER.is_match(name) || name.contains("投稿信") {
        "cover"
    } else if name.contains("suppl")
        || name.contains("rebuttal")
        || name.contains("response")
        || name.contains("补充")
    {
        "supplement"
    } else if TRANSLATION.is_match(name) {
        "translation"
    } else if class.is_some() && class.as_deref() != Some("subfiles") {
        "manuscript"
    } else {
        "section"
    };
    (role, class)
}

fn eligible(file: &PaperFileItem) -> bool {
    file.relative_path.to_ascii_lowercase().ends_with(".tex")
        && !matches!(file.role.as_deref(), Some("figure" | "unreadable"))
}

fn rank(file: &PaperFileItem) -> (u8, usize, std::cmp::Reverse<u64>, &str) {
    let name = file.file_name.to_ascii_lowercase();
    let priority = if name == "main.tex" {
        0
    } else if name.contains("manuscript") || name == "paper.tex" || name.contains("正文") {
        1
    } else if name.contains("sample") || name.contains("template") || name.contains("example") {
        3
    } else {
        2
    };
    (
        priority,
        file.relative_path.matches('/').count(),
        std::cmp::Reverse(file.size_bytes),
        &file.relative_path,
    )
}

struct Inventory {
    visited: usize,
    tex_bytes: u64,
    files: Vec<PaperFileItem>,
    assets: Vec<ProjectAssetItem>,
}

impl Inventory {
    fn visit(&mut self, root: &Path, dir: &Path, depth: usize) -> Result<(), String> {
        let entries = fs::read_dir(dir).map_err(|e| format!("无法扫描 {}：{e}", dir.display()))?;
        for entry in entries {
            let entry = entry.map_err(|e| e.to_string())?;
            self.visited += 1;
            if self.visited > 8000 || depth > 8 || self.files.len() + self.assets.len() >= 1200 {
                return Err("目录过大或层级过深，请直接选择存放论文主稿的文件夹。".into());
            }
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.starts_with('.') || name.contains([':', '\\']) || name.ends_with([' ', '.']) {
                continue;
            }
            let path = entry.path();
            let meta = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
            if is_link(&meta) {
                continue;
            }
            if meta.is_dir() {
                if !should_skip_dir(&name) {
                    self.visit(root, &path, depth + 1)?;
                }
                continue;
            }
            if !meta.is_file() {
                continue;
            }
            let rel = path
                .strip_prefix(root)
                .map_err(|e| e.to_string())?
                .to_string_lossy()
                .replace('\\', "/");
            let lower = rel.to_ascii_lowercase();
            let ext = lower.rsplit_once('.').map_or("", |(_, ext)| ext);
            let modified_at = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |t| t.as_millis() as u64);
            if matches!(ext, "pdf" | "png" | "jpeg" | "jpg" | "svg" | "webp") {
                self.assets.push(ProjectAssetItem {
                    folder: rel.rsplit_once('/').map_or(".", |(dir, _)| dir).into(),
                    relative_path: rel,
                    file_name: name,
                    ext: ext.into(),
                    size_bytes: meta.len(),
                    modified_at,
                });
                continue;
            }
            let mut category = classify_paper_file(&rel);
            let mut role = None;
            let mut document_class = None;
            match ext {
                "tex" | "tikz" => {
                    let mut source = String::new();
                    const MAX_FILE: u64 = 4 * 1024 * 1024;
                    self.tex_bytes += meta.len().min(MAX_FILE);
                    if self.tex_bytes > 32 * 1024 * 1024 {
                        return Err("TeX 源码总量过大，请选择更具体的论文子目录。".into());
                    }
                    let (kind, class) = if meta.len() > MAX_FILE
                        || fs::File::open(&path)
                            .and_then(|f| f.take(MAX_FILE + 1).read_to_string(&mut source))
                            .is_err()
                        || source.contains('\0')
                    {
                        ("unreadable", None)
                    } else {
                        classify_tex(&lower, &source)
                    };
                    category = match kind {
                        "figure" => "figure_tikz",
                        "section" if ext == "tex" => "section",
                        _ => "support",
                    }
                    .into();
                    role = Some(kind.into());
                    document_class = class;
                }
                "bbl" => category = "bib".into(),
                "bst" => category = "style".into(),
                "bib" | "sty" | "cls" => {}
                _ => continue,
            }
            self.files.push(PaperFileItem {
                relative_path: rel,
                file_name: name,
                category,
                size_bytes: meta.len(),
                modified_at,
                role,
                document_class,
            });
        }
        Ok(())
    }
}

fn scan(root: &Path, saved: &PaperMarker) -> Result<PaperScan, String> {
    let mut inventory = Inventory {
        files: vec![],
        assets: vec![],
        visited: 0,
        tex_bytes: 0,
    };
    inventory.visit(root, root, 0)?;
    let Inventory {
        mut files,
        mut assets,
        ..
    } = inventory;
    files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    let selected = files
        .iter()
        .find(|f| eligible(f) && f.relative_path == saved.main_file)
        .or_else(|| {
            files
                .iter()
                .filter(|f| eligible(f) && f.role.as_deref() == Some("manuscript"))
                .min_by(|a, b| rank(a).cmp(&rank(b)))
        });
    let main_file = selected
        .map(|f| f.relative_path.clone())
        .unwrap_or_default();
    // Never offer manuscript PDFs (or an unrelated dataset) as insertion assets.
    assets.retain(|asset| {
        let stem = asset.relative_path.rsplit_once('.').unwrap().0;
        figure_folder(&asset.folder.to_ascii_lowercase())
            || files.iter().any(|file| {
                file.category == "figure_tikz"
                    && file
                        .relative_path
                        .rsplit_once('.')
                        .is_some_and(|(base, _)| base == stem)
            })
    });
    assets.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    Ok(PaperScan {
        files,
        assets,
        main_file,
        main_pdf: None,
        journal: saved.import_journal.clone(),
    })
}

/// Only the user's explicit confirmation writes the marker. Reopening uses
/// the same scan and refuses to silently substitute another compilation root.
pub(super) fn open(root: &Path, choice: Option<PaperChoice>) -> Result<Option<PaperScan>, String> {
    let mut saved = marker(root)?;
    if choice.is_none() && saved.import_journal.is_none() {
        return Ok(None);
    }
    let mut paper = scan(root, &saved)?;
    let confirming = choice.is_some();
    if let Some(choice) = choice {
        if !matches!(
            choice.journal.as_str(),
            "general" | "bspc" | "elsevier" | "springer" | "ieee-access" | "plos-one"
        ) {
            return Err("请选择有效的投稿指南。".into());
        }
        saved.main_file = choice.main_file;
        saved.import_journal = Some(choice.journal);
    }
    let main = paper
        .files
        .iter_mut()
        .find(|file| eligible(file) && file.relative_path == saved.main_file)
        .ok_or("主文件不存在或不是可读的论文 .tex 文件，请重新「导入已有论文」并选择主文件。")?;
    main.category = "main".into();
    paper.main_file = saved.main_file.clone();
    let pdf = Path::new(&saved.main_file).with_extension("pdf");
    if fs::symlink_metadata(root.join(&pdf))
        .is_ok_and(|m| m.is_file() && !is_link(&m) && m.len() > 0)
    {
        paper.main_pdf = Some(pdf.to_string_lossy().replace('\\', "/"));
    }
    paper.journal = saved.import_journal.clone();
    if confirming {
        write_paper_marker(root, &saved)?;
    }
    Ok(Some(paper))
}

#[tauri::command]
pub async fn project_inspect_paper(project_dir: String) -> Result<PaperScan, String> {
    let root = Path::new(project_dir.trim());
    if !root.is_dir() {
        return Err("请选择存放论文主稿的文件夹。".into());
    }
    scan(root, &marker(root)?)
}

/// User-triggered publication of one standalone diagram, never a side effect
/// of scanning, opening, saving the source or compiling the manuscript.
#[tauri::command]
pub async fn project_compile_figure(
    project_dir: String,
    relative_path: String,
    expected_content: String,
    replace: bool,
) -> Result<String, String> {
    let root = Path::new(project_dir.trim());
    let paper = open(root, None)?.ok_or("请先导入已有论文。")?;
    if !paper.files.iter().any(|file| {
        file.relative_path == relative_path
            && file.category == "figure_tikz"
            && file.document_class.is_some()
            && file.relative_path.to_ascii_lowercase().ends_with(".tex")
    }) {
        return Err("只可单独编译已识别的独立 TikZ .tex 图源。".into());
    }
    let source = root.join(&relative_path);
    let check_source = || {
        if fs::read_to_string(&source).is_ok_and(|text| text == expected_content) {
            Ok(())
        } else {
            Err("图源已更改，请保存后重新编译。".to_string())
        }
    };
    check_source()?;
    let relative_pdf = Path::new(&relative_path)
        .with_extension("pdf")
        .to_string_lossy()
        .replace('\\', "/");
    let pdf = super::checked_project_output(&project_dir, &relative_pdf)?;
    if pdf.exists() && !replace {
        return Err("同名 PDF 已存在，请刷新并确认替换。".into());
    }
    let previous = fs::metadata(&pdf).and_then(|m| m.modified()).ok();
    let dir = std::env::temp_dir().join(format!("agentikz-figure-{}", uuid::Uuid::new_v4()));
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let result = async {
        crate::tex::compiler::compile_entry_to(root, &relative_path, &dir).await?;
        check_source()?;
        if fs::metadata(&pdf).and_then(|m| m.modified()).ok() != previous {
            return Err("编译期间 PDF 已被其他程序修改，未替换。".into());
        }
        let built = dir.join(pdf.file_name().ok_or("无法确定配图文件名")?);
        let staged = pdf.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
        let published = fs::copy(built, &staged).and_then(|_| fs::rename(&staged, &pdf));
        if let Err(error) = published {
            let _ = fs::remove_file(staged);
            return Err(format!("无法更新配图 PDF，请检查文件是否被占用：{error}"));
        }
        Ok(relative_pdf)
    }
    .await;
    let _ = fs::remove_dir_all(dir);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::{project_open_workspace, project_write_text_file};
    use std::path::PathBuf;

    struct Fixture(PathBuf);
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const MANUSCRIPT: &str = r"\documentclass[preprint]{elsarticle}
\begin{document}\section{Method}
\begin{tikzpicture}\node {Inline};\end{tikzpicture}
\end{document}";
    const FIGURE: &str = r"\documentclass[tikz,border=1pt]{standalone}
\begin{document}\begin{tikzpicture}\node[draw] (a) at (0,0) {Diagram};\end{tikzpicture}\end{document}";
    const FIG_PATH: &str = "figures/fig_workflow.tex";

    fn fixture() -> Fixture {
        let dir =
            std::env::temp_dir().join(format!("agentikz-import-test-{}", uuid::Uuid::new_v4()));
        for sub in ["figures", "text/parts", "__pycache__", "build"] {
            fs::create_dir_all(dir.join(sub)).unwrap();
        }
        for (file, text) in [
            ("BSPC_manuscript.tex", MANUSCRIPT),
            ("BSPC_manuscript_zh.tex", MANUSCRIPT),
            ("BSPC_highlights.tex", r"\documentclass{article}\begin{document}Highlights\end{document}"),
            ("BSPC_manuscript.pdf", "existing manuscript"),
            ("BSPC_manuscript.bbl", "reference list"),
            ("BSPC_manuscript.aux", "generated"),
            ("BSPC_manuscript_zh.docx", "unrelated"),
            ("BSPC_highlights.spl", "generated"),
            ("refs.bib", "@article{}"),
            ("text/parts/method.tex", r"\section{Method}"),
            ("__pycache__/main.tex", MANUSCRIPT),
            ("build/main.tex", MANUSCRIPT),
            ("main.tex", "% \\documentclass{article}\n\\begin{verbatim}\\documentclass{article}\\end{verbatim}"),
            (FIG_PATH, FIGURE),
            ("figures/fig_workflow.pdf", "existing figure"),
            ("figures/fig_workflow.png", "png"),
            ("figures/fig_workflow.log", "generated"),
            ("figures/fig1-architecture.tikz", r"\begin{tikzpicture}\node {A};\end{tikzpicture}"),
        ] {
            fs::write(dir.join(file), text).unwrap();
        }
        Fixture(dir)
    }

    fn choice(main: &str) -> PaperChoice {
        PaperChoice {
            main_file: main.into(),
            journal: "bspc".into(),
        }
    }

    #[test]
    fn an_inline_diagram_is_not_a_standalone_source() {
        let chapter = r"\section{Architecture}\begin{tikzpicture}\node {A};\end{tikzpicture}";
        assert_eq!(classify_tex("sec/model.tex", chapter).0, "section");
        assert_eq!(classify_tex("discovery.tex", MANUSCRIPT).0, "manuscript");
        assert_eq!(classify_tex("coverletter.tex", MANUSCRIPT).0, "cover");
        assert_eq!(
            classify_tex("part.tex", r"\documentclass[../main.tex]{subfiles}").0,
            "section"
        );
    }

    #[tokio::test]
    async fn scans_bspc_without_side_effects_and_persists_the_confirmed_entry() {
        let Fixture(ref root) = fixture();
        let dir = root.to_string_lossy().to_string();
        let preview = project_inspect_paper(dir.clone()).await.unwrap();
        assert_eq!(preview.main_file, "BSPC_manuscript.tex");
        assert!(!root.join("agentikzfile").exists());
        assert_eq!(preview.assets.len(), 2);
        assert_eq!(preview.files.len(), 9);
        let item = |path: &str| {
            preview
                .files
                .iter()
                .find(|f| f.relative_path == path)
                .unwrap()
        };
        assert_eq!(
            item("BSPC_highlights.tex").role.as_deref(),
            Some("highlights")
        );
        assert_eq!(
            item("BSPC_manuscript_zh.tex").role.as_deref(),
            Some("translation")
        );
        assert_eq!(
            item("BSPC_manuscript.tex").document_class.as_deref(),
            Some("elsarticle")
        );
        assert_eq!(item("text/parts/method.tex").category, "section");
        assert_eq!(item(FIG_PATH).category, "figure_tikz");
        assert_eq!(item("BSPC_manuscript.bbl").category, "bib");
        assert_eq!(item("main.tex").role.as_deref(), Some("section"));
        for invalid in [
            FIG_PATH,
            "refs.bib",
            "../outside.tex",
            "__pycache__/main.tex",
            "missing.tex",
        ] {
            assert!(project_open_workspace(dir.clone(), Some(choice(invalid)))
                .await
                .is_err());
            assert!(!root.join("agentikzfile").exists());
        }
        let opened = project_open_workspace(dir.clone(), Some(choice("BSPC_manuscript.tex")))
            .await
            .unwrap();
        let paper = opened.imported_paper.unwrap();
        assert_eq!(paper.main_pdf.as_deref(), Some("BSPC_manuscript.pdf"));
        assert_eq!(
            paper.files.iter().filter(|f| f.category == "main").count(),
            1
        );
        assert!(opened.canvases.is_empty());
        assert_eq!(opened.assets.len(), 2);
        let alternate = "BSPC_manuscript_zh.tex";
        project_open_workspace(dir.clone(), Some(choice(alternate)))
            .await
            .unwrap();
        let restored = project_open_workspace(dir.clone(), None)
            .await
            .unwrap()
            .imported_paper
            .unwrap();
        assert_eq!(restored.main_file, alternate);
        assert_eq!(restored.journal.as_deref(), Some("bspc"));
        assert_eq!(
            fs::read_to_string(root.join("BSPC_manuscript.tex")).unwrap(),
            MANUSCRIPT
        );
        assert_eq!(fs::read_to_string(root.join(FIG_PATH)).unwrap(), FIGURE);
        assert_eq!(
            fs::read_to_string(root.join("figures/fig_workflow.pdf")).unwrap(),
            "existing figure"
        );
        fs::remove_file(root.join(alternate)).unwrap();
        assert!(project_open_workspace(dir, None).await.is_err());
    }

    #[tokio::test]
    async fn refuses_to_overwrite_a_newer_external_edit() {
        let Fixture(ref root) = fixture();
        let dir = root.to_string_lossy().to_string();
        fs::write(root.join(FIG_PATH), "external edit").unwrap();
        assert!(project_write_text_file(
            dir,
            FIG_PATH.into(),
            "canvas edit".into(),
            Some(FIGURE.into())
        )
        .await
        .is_err());
        assert_eq!(
            fs::read_to_string(root.join(FIG_PATH)).unwrap(),
            "external edit"
        );
    }

    #[tokio::test]
    async fn compiles_only_a_confirmed_figure_and_keeps_the_previous_pdf_on_failure() {
        if !crate::tex::engine::tests::use_staged_runtime() {
            return;
        }
        let Fixture(ref root) = fixture();
        let dir = root.to_string_lossy().to_string();
        project_open_workspace(dir.clone(), Some(choice("BSPC_manuscript.tex")))
            .await
            .unwrap();
        assert!(project_compile_figure(
            dir.clone(),
            "BSPC_manuscript.tex".into(),
            MANUSCRIPT.into(),
            true
        )
        .await
        .is_err());
        assert!(
            project_compile_figure(dir.clone(), FIG_PATH.into(), FIGURE.into(), false)
                .await
                .is_err()
        );
        let pdf = project_compile_figure(dir.clone(), FIG_PATH.into(), FIGURE.into(), true)
            .await
            .unwrap();
        assert_eq!(pdf, "figures/fig_workflow.pdf");
        let rendered = fs::read(root.join(&pdf)).unwrap();
        assert!(rendered.starts_with(b"%PDF"));
        assert_eq!(
            fs::read_to_string(root.join("figures/fig_workflow.png")).unwrap(),
            "png"
        );
        assert_eq!(
            fs::read_to_string(root.join("BSPC_manuscript.pdf")).unwrap(),
            "existing manuscript"
        );
        let broken = FIGURE.replace("Diagram", "\\undefinedcommand");
        fs::write(root.join(FIG_PATH), &broken).unwrap();
        assert!(project_compile_figure(dir, FIG_PATH.into(), broken, true)
            .await
            .is_err());
        assert_eq!(fs::read(root.join(pdf)).unwrap(), rendered);
    }
}
