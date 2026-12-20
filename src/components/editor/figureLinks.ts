import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import type { FigureLink } from '../../core/paper/figure-links';

export const setFigureLinks = StateEffect.define<FigureLink[]>();
export const figureLinkField = StateField.define({
  create: () => Decoration.none,
  update(current, transaction) {
    for (const effect of transaction.effects) {
      if (!effect.is(setFigureLinks)) continue;
      return Decoration.set(effect.value.filter((link) => link.to <= transaction.newDoc.length).map((link) =>
        Decoration.mark({
          class: 'paper-linked-figure',
          attributes: {
            'data-figure-start': String(link.from),
            title: `Ctrl / ⌘ + 单击编辑 ${link.source} · ${link.format}`,
          },
        }).range(link.from, link.to)), true);
    }
    return transaction.docChanged ? Decoration.none : current;
  },
  provide: (field) => EditorView.decorations.from(field),
});
