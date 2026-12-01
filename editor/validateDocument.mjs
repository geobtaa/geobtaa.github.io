import { parseContent } from './content.mjs';
import { splitBody, canRemoveProtected } from '../src/components/editor/bodySegments.ts';
import { LINK_CARD_IMPORT } from '../src/components/editor/linkCardMdx.ts';
import { LINK_BUTTON_IMPORT } from '../src/components/editor/linkButtonMdx.ts';
import { SIMPLE_COMPONENTS } from '../src/components/editor/simpleComponents.ts';
import { COLLECTION_BLOCKS } from '../src/components/editor/collectionMdx.ts';
import { HIGHLIGHT_START, HIGHLIGHT_END } from '../src/components/editor/highlightMarkers.ts';
import { parseBodySyntax, mdxOnlyMarkdownNode, MDX_COMPONENT_MESSAGE } from '../src/components/editor/contentSyntax.ts';
import { parseContainedLinkCards } from '../src/components/editor/containedLinkCards.ts';
import { parseLegacyChipList } from '../src/components/editor/legacyChipList.ts';
import { parseLegacyCardGrid } from '../src/components/editor/legacyCardGrid.ts';

const generatedImports = new Set([
  LINK_CARD_IMPORT, LINK_BUTTON_IMPORT,
  ...Object.values(SIMPLE_COMPONENTS).map(({ component, binding }) => `import { ${component} as ${binding} } from '@astrojs/starlight/components';`),
  ...[...Object.values(COLLECTION_BLOCKS), HIGHLIGHT_START, HIGHLIGHT_END].map(({ binding, path }) => `import ${binding} from '${path}';`),
]);
const invalid = message => Object.assign(new Error(message), { status: 400 });
const key = source => source.replace(/\r?\n$/, '');

export async function validateDocument(content, { filename = 'new.mdx', originalBody = '', protectedRemovals = [] } = {}) {
  const body = parseContent(content).body;
  const format = filename.endsWith('.md') ? 'md' : 'mdx';
  if (format === 'md') {
    const components = source => parseBodySyntax(source, 'md').children
      .filter(node => mdxOnlyMarkdownNode(node, source))
      .map(node => source.slice(node.position.start.offset, node.position.end.offset));
    if (JSON.stringify(components(body)) !== JSON.stringify(components(originalBody))) {
      throw invalid(`${MDX_COMPONENT_MESSAGE} Existing component source must remain unchanged. Nothing was saved to GitHub.`);
    }
  }
  // Compile, but never evaluate, the generated document. Keep the compiler off
  // the editor's startup path; both authenticated gateways await this before
  // creating any GitHub blob, commit or branch.
  try {
    const [{ compile }, { default: remarkGfm }, { default: remarkDirective }] = await Promise.all([
      import('@mdx-js/mdx'), import('remark-gfm'), import('remark-directive'),
    ]);
    await compile(body, { format, remarkPlugins: [remarkGfm, remarkDirective] });
  } catch (error) {
    const place = error.line ? ` at body line ${error.line}${error.column ? `:${error.column}` : ''}` : '';
    throw invalid(`Invalid ${format === 'mdx' ? 'MDX' : 'Markdown'}${place}: ${error.reason || error.message}. Nothing was saved to GitHub.`);
  }
  const protectedBlocks = source => splitBody(source, { mergeProtected: false, format }).filter(segment => segment.kind === 'protected').map(segment => ({
    raw: segment.content,
    removable: canRemoveProtected(segment, format),
    kind: segment.legacyCardGrid ? 'legacyCardGrid' : segment.legacyChipList ? 'legacyChipList' : segment.containedLinkCards ? 'containedLinkCards' : 'protected',
    parts: segment.legacyCardGrid ? parseLegacyCardGrid(segment.content).protectedParts : segment.legacyChipList ? parseLegacyChipList(segment.content).protectedParts : segment.containedLinkCards ? parseContainedLinkCards(segment.content).protectedParts : [segment.content],
  }));
  if (!Array.isArray(protectedRemovals) || protectedRemovals.length > 1024 || protectedRemovals.some(source => typeof source !== 'string') || protectedRemovals.reduce((size, source) => size + source.length, 0) > 1_000_000) throw invalid('Invalid protected block removal records.');
  const originals = protectedBlocks(originalBody);
  // Records are exact source identities bound to the authoritative baseline by
  // the caller's SHA check. Repeated identical blocks consume one record each.
  const eligible = [...originals];
  for (const source of protectedRemovals) {
    const index = eligible.findIndex(block => block.removable && key(block.raw) === key(source));
    if (index < 0) throw invalid('A requested removal is not an eligible original content block. Reload the page; setup and uncertain source cannot be removed.');
    eligible.splice(index, 1);
  }
  const removals = protectedRemovals.map(key);
  const changed = () => invalid('Saving stopped: existing read-only content was changed, removed or moved, or pasted code (such as HTML) was added. Undo that change, or remove the pasted code and use the editor’s own tools instead: text formatting, lists, links, images and blocks. Nothing was saved to GitHub.');
  // Compare parsed blocks, not substring occurrences: wrapping source in a
  // code fence must not satisfy the preservation check by hiding the bytes.
  // Appending a separator after a former EOF block is allowed; changing an
  // existing line ending, indentation, or trailing spaces is not.
  const same = (block, original) => block.kind === original.kind && block.parts.length === original.parts.length && block.parts.every((part, partIndex) => {
    const previous = original.parts[partIndex];
    return partIndex === block.parts.length - 1 ? key(part) === key(previous) && part.startsWith(previous) : part === previous;
  });
  // Remaining protected blocks must be the originals, in order, minus the
  // removed ones. Identical blocks (e.g. repeated <hr/>) are interchangeable,
  // so any one of them may be the removed copy.
  let index = 0;
  const skipRemoved = () => {
    const original = originals[index], at = original?.removable ? removals.indexOf(key(original.raw)) : -1;
    if (at < 0) return false;
    removals.splice(at, 1); index++; return true;
  };
  for (const block of protectedBlocks(body)) {
    while (originals[index] && !same(block, originals[index]) && skipRemoved());
    if (originals[index] && same(block, originals[index])) { index++; continue; }
    if (generatedImports.has(block.raw.trim())) continue;
    if (originals.length) throw changed();
    throw invalid('This page contains unsupported code, such as pasted HTML. Remove it and use the editor’s own tools instead: text formatting, lists, links, images and blocks. Nothing was saved to GitHub.');
  }
  while (skipRemoved());
  if (index !== originals.length || removals.length) throw changed();
}
