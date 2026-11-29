import { parseBodySyntax, supportedMarkdownNode } from './contentSyntax.ts';
import { encodeAttribute, decodeAttribute } from './linkCardMdx.ts';
import { ensureDefaultComponentImport } from './starlightImports.ts';
import { parseCollectionData } from '../editor-blocks/data.mjs';
import { matchLegacyChipList, parseLegacyChipList, updateLegacyChipList } from './legacyChipList.ts';
import { matchLegacyCardGrid, parseLegacyCardGrid, updateLegacyCardGrid } from './legacyCardGrid.ts';

export const COLLECTION_BLOCKS = {
  chipList: { label: 'Chip List', binding: 'CmsChipList', property: 'items', node: 'chipListBlock', path: 'src/components/editor-blocks/ChipList.astro' },
  cardGrid: { label: 'Card Grid', binding: 'CmsCardGrid', property: 'cards', node: 'cardGridBlock', path: 'src/components/editor-blocks/CardGrid.astro' },
  metrics: { label: 'Metrics', binding: 'CmsMetrics', property: 'items', node: 'metricsBlock', path: 'src/components/editor-blocks/Metrics.astro' },
  imageShowcase: { label: 'Image Showcase', binding: 'CmsImageShowcase', property: 'entries', node: 'imageShowcaseBlock', path: 'src/components/editor-blocks/ImageShowcase.astro' },
  linkShowcase: { label: 'Link Showcase', binding: 'CmsLinkShowcase', property: 'entries', node: 'linkShowcaseBlock', path: 'src/components/editor-blocks/LinkShowcase.astro' },
} as const;
export type CollectionKind = keyof typeof COLLECTION_BLOCKS;
export type GridCard = { title: string; body: string };
export type Metric = { label: string; value: string };
export type ShowcaseEntry = { title: string; href: string; image?: string; description: string };
export type CollectionData = string[] | GridCard[] | Metric[] | ShowcaseEntry[];
// Showcases can hold dozens of entries, so they store one JSON entry per line
// in a single-quoted attribute. Other blocks keep their one-line format.
const SHOWCASE_KINDS = ['imageShowcase', 'linkShowcase'];
export const COLLECTION_KINDS = Object.keys(COLLECTION_BLOCKS) as CollectionKind[];

export function emptyCollectionData(kind: CollectionKind): CollectionData {
  if (kind === 'chipList') return [''];
  if (kind === 'metrics') return [{ label: '', value: '' }];
  if (kind === 'imageShowcase') return [{ title: '', href: '', image: '', description: '' }];
  if (kind === 'linkShowcase') return [{ title: '', href: '', description: '' }];
  return [{ title: '', body: '' }, { title: '', body: '' }];
}

// Keep unfamiliar card content protected rather than letting an editor drop it.
export function supportedCardBody(body: string) {
  const allowed = (node: Parameters<typeof supportedMarkdownNode>[0]): boolean => !['image', 'table', 'html'].includes(node.type) && supportedMarkdownNode(node) && (!node.children || node.children.every(allowed));
  return parseBodySyntax(body, 'md').children.every(allowed);
}

export function createCollectionMdx(kind: CollectionKind, data: CollectionData) {
  const config = COLLECTION_BLOCKS[kind];
  if (SHOWCASE_KINDS.includes(kind)) {
    const json = data.length ? `[\n${data.map(entry => `  ${JSON.stringify(entry)}`).join(',\n')}\n]` : '[]';
    return `<${config.binding} ${config.property}='${encodeAttribute(json, "'")}' />`;
  }
  // Quoted JSON keeps arbitrary chip text and Markdown out of MDX expressions.
  return `<${config.binding} ${config.property}="${encodeAttribute(JSON.stringify(data))}" />`;
}

export function parseCollectionMdx(source: string): { kind: CollectionKind; data: CollectionData; raw: string } | null {
  const legacy = parseLegacyChipList(source);
  if (legacy) return { kind: 'chipList', data: legacy.items, raw: source };
  const grid = parseLegacyCardGrid(source);
  if (grid) return { kind: 'cardGrid', data: grid.cards.map(({ title, body }) => ({ title, body })), raw: source };
  for (const kind of COLLECTION_KINDS) {
    const config = COLLECTION_BLOCKS[kind];
    const match = source.trim().match(SHOWCASE_KINDS.includes(kind) ? new RegExp(`^<${config.binding} ${config.property}='([^']*)' \\/>$`) : new RegExp(`^<${config.binding} ${config.property}="([^"\\r\\n]*)" \\/>$`));
    if (!match) continue;
    const data = parseCollectionData(kind, decodeAttribute(match[1]));
    if (!data || (kind === 'cardGrid' && !(data as GridCard[]).every(card => supportedCardBody(card.body)))) return null;
    if (createCollectionMdx(kind, data) !== source.trim()) return null;
    return { kind, data, raw: source };
  }
  return null;
}

export function updateCollectionMdx(source: string, data: CollectionData) {
  if (parseLegacyChipList(source)) return updateLegacyChipList(source, data as string[]);
  if (parseLegacyCardGrid(source)) return updateLegacyCardGrid(source, data as GridCard[]);
  const parsed = parseCollectionMdx(source);
  if (!parsed || JSON.stringify(parsed.data) === JSON.stringify(data)) return source;
  return `${source.match(/^\s*/)?.[0] || ''}${createCollectionMdx(parsed.kind, data)}${source.match(/\s*$/)?.[0] || ''}`;
}

export function matchCollectionBlock(source: string, kind: CollectionKind) {
  if (kind === 'cardGrid') {
    const grid = matchLegacyCardGrid(source);
    if (grid) return grid;
  }
  if (kind === 'chipList') {
    const legacy = matchLegacyChipList(source);
    if (legacy) return legacy;
  }
  const { binding, property } = COLLECTION_BLOCKS[kind];
  if (SHOWCASE_KINDS.includes(kind)) return source.match(new RegExp(`^([ \\t]*<${binding} ${property}='[^']*' \\/>[ \\t]*(?:\\r?\\n|$))`))?.[1] || null;
  return source.match(new RegExp(`^([ \\t]*<${binding} ${property}="[^"\\r\\n]*" \\/>[ \\t]*(?:\\r?\\n|$))`))?.[1] || null;
}

export function ensureCollectionImport(source: string, kind: CollectionKind) {
  const { binding, path } = COLLECTION_BLOCKS[kind];
  return ensureDefaultComponentImport(source, binding, path);
}

export function collectionKindForNode(name: string) {
  return COLLECTION_KINDS.find(kind => COLLECTION_BLOCKS[kind].node === name);
}
