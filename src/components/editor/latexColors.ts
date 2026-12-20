import { Decoration, ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';

// Lightweight lexical colors only. Avoid reparsing the entire manuscript on
// cursor moves and never use the highlighting result for source edits.
const styles = {
  command: Decoration.mark({ class: 'tex-command' }),
  environment: Decoration.mark({ class: 'tex-environment' }),
  comment: Decoration.mark({ class: 'tex-comment' }),
  math: Decoration.mark({ class: 'tex-math' }),
  reference: Decoration.mark({ class: 'tex-reference' }),
};

function paint(view: EditorView) {
  const ranges = [];
  const token = /\\(?:begin|end)\s*\{[^{}\r\n]*\}|\\(?:ref|eqref|cite\w*|label|input|include|includegraphics|bibliography)\b|\\(?:[a-zA-Z@]+|[^\r\n])|%[^\r\n]*|\$(?:\\[^\r\n]|[^\\$%\r\n])+\$/g;
  for (const { from, to } of view.visibleRanges) {
    for (const match of view.state.sliceDoc(from, to).matchAll(token)) {
      const text = match[0];
      const offset = from + match.index!;
      const style = text.startsWith('%') ? styles.comment : text.startsWith('$') ? styles.math
        : text.includes('{') ? styles.environment : /^\\(ref|eqref|cite|label|input|include|bibliography)/.test(text)
          ? styles.reference : styles.command;
      ranges.push(style.range(offset, offset + text.length));
    }
  }
  return Decoration.set(ranges);
}

export const latexColors = ViewPlugin.fromClass(class {
  decorations;
  constructor(view: EditorView) { this.decorations = paint(view); }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged) this.decorations = paint(update.view);
  }
}, { decorations: (plugin) => plugin.decorations });
