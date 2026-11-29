import { createElement as h, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { COLLECTION_BLOCKS, COLLECTION_KINDS, collectionKindForNode, createCollectionMdx, matchCollectionBlock, parseCollectionMdx, updateCollectionMdx, type CollectionData, type CollectionKind, type GridCard, type Metric, type ShowcaseEntry } from './collectionMdx.ts';
import { CardBodyEditor } from './CardBodyEditor.ts';
import { parseLegacyCardGrid } from './legacyCardGrid.ts';

type Entry = { id: number; value: string; title: string; body: string; href: string; image: string; description: string };
const showcase = (kind: CollectionKind) => kind === 'imageShowcase' || kind === 'linkShowcase';
function entriesFor(kind: CollectionKind, data: CollectionData): Entry[] {
  return data.map((value, index) => {
    const item = showcase(kind) ? value as ShowcaseEntry : null;
    return { id: index + 1, value: kind === 'chipList' ? value as string : kind === 'metrics' ? (value as Metric).value : '', title: kind === 'cardGrid' || item ? (value as GridCard).title : kind === 'metrics' ? (value as Metric).label : '', body: kind === 'cardGrid' ? (value as GridCard).body : '', href: item?.href || '', image: item?.image || '', description: item?.description || '' };
  });
}
function dataFor(kind: CollectionKind, entries: Entry[]): CollectionData {
  if (kind === 'imageShowcase') return entries.map(({ title, href, image, description }) => ({ title, href, image, description }));
  if (kind === 'linkShowcase') return entries.map(({ title, href, description }) => ({ title, href, description }));
  if (kind === 'chipList') return entries.map(entry => entry.value);
  if (kind === 'metrics') return entries.map(({ title, value }) => ({ label: title, value }));
  return entries.map(({ title, body }) => ({ title, body }));
}

function CollectionEditor({ node, updateAttributes, extension }: NodeViewProps) {
  const kind = collectionKindForNode(node.type.name)!;
  const chipList = kind === 'chipList';
  const metrics = kind === 'metrics';
  const cardGrid = kind === 'cardGrid';
  const legacyGrid = cardGrid ? parseLegacyCardGrid(node.attrs.raw || '') : null;
  const legacy = !!legacyGrid;
  const readOnly = extension.options.readOnly;
  const images = kind === 'imageShowcase';
  const links = kind === 'linkShowcase';
  const item = chipList ? 'chip' : metrics ? 'metric' : images ? 'image' : links ? 'link' : 'card';
  const itemLabel = item[0].toUpperCase() + item.slice(1);
  const imageUrl: (source: string) => string = extension.options.imageUrl;
  const [entries, setEntries] = useState<Entry[]>(node.attrs.entries);
  const entriesRef = useRef(entries);
  const root = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ id?: number; direction?: string } | null>(null);
  const nextId = useRef(Math.max(0, ...entries.map(entry => entry.id)) + 1);
  const [status, setStatus] = useState('');
  useEffect(() => { entriesRef.current = node.attrs.entries; setEntries(node.attrs.entries); }, [node.attrs.entries]);
  useEffect(() => {
    if (!pendingFocus.current) return;
    const { id, direction } = pendingFocus.current;
    pendingFocus.current = null;
    const entry = root.current?.querySelector(`[data-collection-entry="${id}"]`);
    const moveButton = direction ? entry?.querySelector<HTMLButtonElement>(`[data-entry-move="${direction}"]`) : null;
    const target = moveButton && !moveButton.disabled ? moveButton : entry?.querySelector<HTMLInputElement>('input') || root.current?.querySelector<HTMLButtonElement>('[data-add-entry]');
    target?.focus({ preventScroll: true });
  }, [entries]);
  const commit = (next: Entry[]) => { entriesRef.current = next; setEntries(next); updateAttributes({ entries: next }); };
  const change = (id: number, key: 'value' | 'title' | 'body' | 'href' | 'image' | 'description', value: string) => commit(entriesRef.current.map(entry => entry.id === id ? { ...entry, [key]: value } : entry));
  const add = () => {
    const id = Math.max(nextId.current, ...entriesRef.current.map(entry => entry.id + 1)); nextId.current = id + 1;
    pendingFocus.current = { id };
    commit([...entriesRef.current, { id, value: '', title: '', body: '', href: '', image: '', description: '' }]);
    setStatus(`${itemLabel} added.`);
  };
  const remove = (id: number) => {
    const current = entriesRef.current;
    const index = current.findIndex(entry => entry.id === id);
    const next = current.filter(entry => entry.id !== id);
    pendingFocus.current = { id: next[Math.min(index, next.length - 1)]?.id };
    commit(next); setStatus(`${itemLabel} removed.`);
  };
  const move = (id: number, direction: -1 | 1) => {
    const next = [...entriesRef.current];
    const index = next.findIndex(entry => entry.id === id);
    if (!next[index + direction]) return;
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    pendingFocus.current = { id, direction: String(direction) };
    commit(next); setStatus(`${itemLabel} moved to position ${index + direction + 1} of ${next.length}.`);
  };
  return h(NodeViewWrapper, { className: `collection-block collection-${kind}`, contentEditable: false },
    h('div', { ref: root },
      !readOnly && h('strong', { className: 'collection-heading' }, legacyGrid?.standalone ? 'Card' : COLLECTION_BLOCKS[kind].label),
      chipList && h('ul', { className: 'editor-chip-preview', 'aria-label': 'Chip list preview' }, ...entries.filter(entry => entry.value.trim()).map(entry => h('li', { key: entry.id }, entry.value))),
      metrics && h('div', { className: 'cms-metrics-block', 'aria-label': 'Metrics preview' }, h('dl', { className: 'cms-metrics' }, ...entries.filter(entry => entry.title.trim() || entry.value.trim()).map(entry => h('div', { key: entry.id, className: 'cms-metric' }, h('dt', { className: 'cms-metric-label' }, entry.title), h('dd', { className: 'cms-metric-value' }, entry.value))))),
      (images || links) && readOnly && h('div', { className: `cms-showcase cms-showcase-${item}s`, 'aria-label': `${COLLECTION_BLOCKS[kind].label} preview` }, ...entries.filter(entry => entry.title.trim() || entry.image.trim()).map(entry => h('article', { key: entry.id, className: 'cms-showcase-entry' },
        images && entry.image && h('img', { src: imageUrl(entry.image), alt: '' }),
        h('strong', null, entry.title),
        entry.description && h('p', null, entry.description),
      ))),
      !readOnly && h('p', { className: 'collection-status', role: 'status' }, status),
      (cardGrid || !readOnly) && h('div', { className: `collection-${chipList ? 'chip' : metrics ? 'metric' : images || links ? 'showcase' : 'card'}-entries` }, ...entries.filter(entry => !readOnly || legacy || entry.title.trim() || entry.body.trim()).map((entry, index) => h(readOnly ? 'article' : 'fieldset', { key: entry.id, className: 'collection-entry', 'data-collection-entry': entry.id },
        !readOnly && h('legend', null, `${itemLabel} ${index + 1}`),
        !readOnly && h('label', null, chipList ? 'Text' : metrics ? 'Label' : legacyGrid?.cards[index]?.heading ? 'First section heading' : 'Title', h('input', { value: chipList ? entry.value : entry.title, 'aria-label': `${itemLabel} ${index + 1} ${chipList ? 'text' : metrics ? 'label' : legacyGrid?.cards[index]?.heading ? 'heading' : 'title'}`, onChange: (event: ChangeEvent<HTMLInputElement>) => change(entry.id, chipList ? 'value' : 'title', event.target.value) })),
        (images || links) && !readOnly && h('label', null, 'Link', h('input', { value: entry.href, placeholder: '/path/ or https://…', 'aria-label': `${itemLabel} ${index + 1} link`, onChange: (event: ChangeEvent<HTMLInputElement>) => change(entry.id, 'href', event.target.value) })),
        (images || links) && !readOnly && h('label', null, 'Description', h('textarea', { rows: 2, value: entry.description, 'aria-label': `${itemLabel} ${index + 1} description`, onChange: (event: ChangeEvent<HTMLTextAreaElement>) => change(entry.id, 'description', event.target.value) })),
        images && !readOnly && h('div', { className: 'showcase-image-field' },
          entry.image && h('img', { src: imageUrl(entry.image), alt: '' }),
          h('label', null, 'Image', h('input', { value: entry.image, placeholder: '@images/example.png', 'aria-label': `Image ${index + 1} file`, onChange: (event: ChangeEvent<HTMLInputElement>) => change(entry.id, 'image', event.target.value) })),
          h('button', { type: 'button', onClick: () => extension.options.chooseImage?.(entry.image, (source: string) => change(entry.id, 'image', source)) }, 'Choose or upload image'),
        ),
        metrics && !readOnly && h('label', null, 'Value', h('input', { value: entry.value, 'aria-label': `Metric ${index + 1} value`, onChange: (event: ChangeEvent<HTMLInputElement>) => change(entry.id, 'value', event.target.value) })),
        cardGrid && readOnly && h(legacyGrid?.cards[index]?.heading ? 'h4' : 'strong', null, entry.title),
        cardGrid && h(CardBodyEditor, { body: entry.body, label: `Card ${index + 1} content`, readOnly, legacy, onChange: body => change(entry.id, 'body', body) }),
        !readOnly && h('div', { className: 'collection-entry-actions' },
          h('button', { type: 'button', 'data-entry-move': '-1', 'aria-label': `Move ${item} ${index + 1} up`, title: `Move up`, disabled: index === 0, onClick: () => move(entry.id, -1) }, '↑'),
          h('button', { type: 'button', 'data-entry-move': '1', 'aria-label': `Move ${item} ${index + 1} down`, title: `Move down`, disabled: index === entries.length - 1, onClick: () => move(entry.id, 1) }, '↓'),
          !legacy && h('button', { type: 'button', 'aria-label': `Remove ${item} ${index + 1}`, onClick: () => remove(entry.id) }, `Remove ${item}`),
        ),
      ))),
      !readOnly && !legacy && h('button', { type: 'button', 'data-add-entry': '', onClick: add }, `Add ${item}`),
    ),
  );
}

export const CollectionBlocks = COLLECTION_KINDS.map(kind => Node.create({
  name: COLLECTION_BLOCKS[kind].node, group: 'block', atom: true, isolating: true,
  addOptions() { return { readOnly: false, imageUrl: (source: string) => source, chooseImage: undefined as undefined | ((current: string, select: (source: string) => void) => void) }; },
  addAttributes() { return { entries: { default: [] }, raw: { default: '' } }; },
  parseHTML() { return [{ tag: `div[data-collection-block="${kind}"]` }]; },
  renderHTML() { return ['div', { 'data-collection-block': kind }]; },
  addNodeView() { return ReactNodeViewRenderer(CollectionEditor, { stopEvent: ({ event }) => !event.type.startsWith('drag') }); },
  parseMarkdown(token, helpers) {
    const parsed = parseCollectionMdx(String(token.raw || ''));
    return helpers.createNode(COLLECTION_BLOCKS[kind].node, { entries: entriesFor(kind, parsed?.data || []), raw: parsed?.raw || '' });
  },
  renderMarkdown(node) {
    const data = dataFor(kind, node.attrs?.entries || []);
    return (node.attrs?.raw ? updateCollectionMdx(node.attrs.raw, data) : createCollectionMdx(kind, data)).replace(/\r?\n$/, '');
  },
  markdownTokenizer: {
    name: COLLECTION_BLOCKS[kind].node, level: 'block',
    start(source) { return source.search(kind === 'chipList' ? /^(?:[ \t]*<CmsChipList\b| {0,3}<(?:ChipList|div)(?=[\s>]))/m : kind === 'cardGrid' ? /^(?:[ \t]*<CmsCardGrid\b| {0,3}<(?:CardGrid|Card)(?=[\s>]))/m : new RegExp(`^[ \\t]*<${COLLECTION_BLOCKS[kind].binding}\\b`, 'm')); },
    tokenize(source) {
      const raw = matchCollectionBlock(source, kind);
      return raw && parseCollectionMdx(raw) ? { type: COLLECTION_BLOCKS[kind].node, raw } : undefined;
    },
  },
}));
