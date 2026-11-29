import assert from 'node:assert/strict';
import test from 'node:test';
import { splitBody } from '../src/components/editor/bodySegments.ts';
import { ensureHighlightImports, newHighlightMdx } from '../src/components/editor/highlightMarkers.ts';
import { createSimpleComponentMdx, emptySimpleFields } from '../src/components/editor/simpleComponents.ts';
import { validateDocument } from './validateDocument.mjs';

test('highlight markers save and reopen exactly, leaving the content between them as ordinary blocks', async () => {
  const card = createSimpleComponentMdx('card', { ...emptySimpleFields(), title: 'Paper', text: 'Read the preprint.' });
  const inserted = ensureHighlightImports(`Intro.\n\n${newHighlightMdx('gold')}\n\n## After\n`).content;
  const body = inserted.replace('Write the highlight here.', `Text with a [link](/maps/).\n\n- One\n- Two\n\n![Map](@images/map.png)\n\n${card}`);
  const segments = splitBody(body);
  assert.equal(segments.map(segment => segment.content).join(''), body, 'splitting and rejoining is byte-for-byte');
  const markers = segments.filter(segment => /<CmsHighlight/.test(segment.content));
  assert.deepEqual(markers.map(segment => [segment.kind, segment.content.trim()]), [['structured', '<CmsHighlight style="gold" />'], ['structured', '<CmsHighlightEnd />']]);
  assert.ok(segments.some(segment => segment.kind === 'markdown' && segment.content.includes('## Highlight title')), 'content inside stays an ordinary Text block');
  await validateDocument(`---\ntitle: Highlight\n---\n\n${body}`, { filename: 'page.mdx' });
  // Anything other than the exact generated marker stays read-only.
  assert.equal(splitBody('<CmsHighlight style="gold" extra />')[0].kind, 'protected');
});
