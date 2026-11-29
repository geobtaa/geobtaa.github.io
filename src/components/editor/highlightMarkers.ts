import { ensureDefaultComponentImport } from './starlightImports.ts';

// A highlight is a start marker and an end marker around ordinary blocks.
// src/plugins/remarkHighlightSections.ts draws the box on the public site.
export const HIGHLIGHT_STYLES = { monthly: 'Monthly highlight', gold: 'Highlight' } as const;
export type HighlightStyle = keyof typeof HIGHLIGHT_STYLES;
export const HIGHLIGHT_START = { binding: 'CmsHighlight', path: 'src/components/editor-blocks/Highlight.astro' };
export const HIGHLIGHT_END = { binding: 'CmsHighlightEnd', path: 'src/components/editor-blocks/HighlightEnd.astro' };
export const HIGHLIGHT_NODE = 'highlightMarkerBlock';

export const createHighlightStartMdx = (style: HighlightStyle) => `<CmsHighlight style="${style}" />`;
export const HIGHLIGHT_END_MDX = '<CmsHighlightEnd />';
// Inserted as one step: start, a Text block for the title and content, end.
export const newHighlightMdx = (style: HighlightStyle = 'monthly') => `${createHighlightStartMdx(style)}\n\n## Highlight title\n\nWrite the highlight here.\n\n${HIGHLIGHT_END_MDX}`;

/** Only the exact generated forms are editable; anything else stays protected. */
export function parseHighlightMarker(source: string): { marker: 'start'; style: HighlightStyle } | { marker: 'end' } | null {
  const candidate = source.trim();
  if (candidate === HIGHLIGHT_END_MDX) return { marker: 'end' };
  const style = candidate.match(/^<CmsHighlight style="(\w+)" \/>$/)?.[1];
  return style && style in HIGHLIGHT_STYLES ? { marker: 'start', style: style as HighlightStyle } : null;
}

export function matchHighlightMarker(source: string) {
  return source.match(/^([ \t]*<CmsHighlight(?:End)?\b[^\r\n]*\/>[ \t]*(?:\r?\n|$))/)?.[1] || null;
}

export function ensureHighlightImports(source: string) {
  const start = ensureDefaultComponentImport(source, HIGHLIGHT_START.binding, HIGHLIGHT_START.path);
  if ('error' in start && start.error) return start;
  return ensureDefaultComponentImport(start.content, HIGHLIGHT_END.binding, HIGHLIGHT_END.path);
}
