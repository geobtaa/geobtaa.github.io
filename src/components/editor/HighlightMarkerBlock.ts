import { createElement as h, type ChangeEvent } from 'react';
import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { HIGHLIGHT_END_MDX, HIGHLIGHT_NODE, HIGHLIGHT_STYLES, createHighlightStartMdx, matchHighlightMarker, parseHighlightMarker, type HighlightStyle } from './highlightMarkers.ts';

function HighlightMarkerView({ node, updateAttributes, extension }: NodeViewProps) {
  const { marker, style } = node.attrs as { marker: 'start' | 'end'; style: HighlightStyle };
  const className = `highlight-marker highlight-marker-${marker} highlight-marker-${style}`;
  if (marker === 'end') return h(NodeViewWrapper, { className, contentEditable: false }, h('strong', null, 'Highlight ends'));
  return h(NodeViewWrapper, { className, contentEditable: false },
    h('strong', null, `★ ${HIGHLIGHT_STYLES[style]} starts`),
    extension.options.readOnly ? null : h('label', null, 'Style ',
      h('select', { value: style, onChange: (event: ChangeEvent<HTMLSelectElement>) => updateAttributes({ style: event.target.value }) },
        ...Object.entries(HIGHLIGHT_STYLES).map(([value, label]) => h('option', { key: value, value }, label)))),
    h('small', null, 'Blocks between this bar and "Highlight ends" appear in the highlight box.'),
  );
}

export const HighlightMarkerBlock = Node.create({
  name: HIGHLIGHT_NODE, group: 'block', atom: true, isolating: true,
  addOptions() { return { readOnly: false }; },
  addAttributes() { return { marker: { default: 'start' }, style: { default: 'monthly' } }; },
  parseHTML() { return [{ tag: 'div[data-highlight-marker]' }]; },
  renderHTML() { return ['div', { 'data-highlight-marker': '' }]; },
  addNodeView() { return ReactNodeViewRenderer(HighlightMarkerView); },
  parseMarkdown(token, helpers) {
    const parsed = parseHighlightMarker(String(token.raw || ''));
    return helpers.createNode(HIGHLIGHT_NODE, parsed?.marker === 'start' ? { marker: 'start', style: parsed.style } : { marker: 'end' });
  },
  renderMarkdown(node) {
    return node.attrs?.marker === 'end' ? HIGHLIGHT_END_MDX : createHighlightStartMdx(node.attrs?.style || 'monthly');
  },
  markdownTokenizer: {
    name: HIGHLIGHT_NODE, level: 'block',
    start(source) { return source.search(/^[ \t]*<CmsHighlight(?:End)?\b/m); },
    tokenize(source) {
      const raw = matchHighlightMarker(source);
      return raw && parseHighlightMarker(raw) ? { type: HIGHLIGHT_NODE, raw } : undefined;
    },
  },
});
