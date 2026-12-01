import assert from 'node:assert/strict';
import test from 'node:test';
import { splitBody, canRemoveProtected } from '../src/components/editor/bodySegments.ts';
import { validateDocument } from './validateDocument.mjs';
import { publicationTestClient } from './publicationTestHelpers.mjs';
import { draftTestRepository } from './draftTestRepository.mjs';
import { parsePage, savePage } from './page.mjs';
const body = "import Widget from './Widget.astro';\n\n<Widget>\nOriginal layout.\n</Widget>\n\n<Other />\n\nAfter.\n";
const wrap = body => `---\ntitle: Removal\ndraft: false\n---\n\n${body}`;
const blocks = splitBody(body).filter(s => canRemoveProtected(s));

test('only explicit complete eligible blocks may be removed; retained source and setup remain exact', async () => {
  assert.equal(blocks.length, 2);
  const next = body.replace(blocks[0].content, 'Replacement text.\n');
  await validateDocument(wrap(next), { originalBody: body, protectedRemovals: [blocks[0].content] });
  for (const records of [[], [blocks[0].content, blocks[0].content], ['<Invented />'], [splitBody(body)[0].content]]) {
    await assert.rejects(validateDocument(wrap(next), { originalBody: body, protectedRemovals: records }));
  }
  for (const altered of [next.replace('<Other />', '<Changed />'), next.replace('./Widget.astro', './Changed.astro'), next.replace('<Other />', '```mdx\n<Other />\n```')]) {
    await assert.rejects(validateDocument(wrap(altered), { originalBody: body, protectedRemovals: [blocks[0].content] }));
  }
  await assert.rejects(validateDocument(wrap(body), { originalBody: body, protectedRemovals: [blocks[0].content] }));
  for (const source of ['<Layout>\n\nimport X from \"./X\";\n\n<X />\n\n</Layout>', '<Layout><script>run()</script></Layout>', '{expression}', '<Broken>', '<Card>\n#### Heading\n\nBody\n</Card>', '<ChipList>\n- One\n</ChipList>']) {
    assert.ok(splitBody(source).every(s => !canRemoveProtected(s)));
  }
  const duplicate = '<Widget />\n\n<Widget />\n';
  await validateDocument(wrap('<Widget />\n'), { originalBody: duplicate, protectedRemovals: ['<Widget />\n'] });
  await assert.rejects(validateDocument(wrap(''), { originalBody: duplicate, protectedRemovals: ['<Widget />\n'] }));
  // Removing a later copy of a repeated block (e.g. the second <hr/>) is allowed.
  const repeated = '<hr/>\n\n<Other />\n\n<hr/>\n';
  await validateDocument(wrap('<hr/>\n\n<Other />\n'), { originalBody: repeated, protectedRemovals: ['<hr/>\n'] });
  await assert.rejects(validateDocument(wrap('<hr/>\n\n<hr/>\n'), { originalBody: repeated, protectedRemovals: ['<hr/>\n'] }));
  await assert.rejects(validateDocument(wrap(next), { filename: 'page.md', originalBody: body, protectedRemovals: [blocks[0].content] }));
});

test('replacing an HTML formatting list with ordinary numeric aspect ratios is a supported explicit removal', async () => {
  const setup = '{/* Previous submission deadline: March 24, 2025. */}\n';
  const list = '1. <strong>Aspect Ratio</strong>: Recommended between 4:3 and 16:9.\n1. <strong>File Name</strong>: `lastname_firstname_YYYY-MM-DD.jpg`.\n';
  const originalBody = `${setup}\n${list}`;
  const replacement = '1. **Aspect Ratio**: Recommended between 4:3 and 16:9.\n2. **File Name**: lastname\\_firstname\\_YYYY-MM-DD.jpg.\n';
  const edited = `${setup}\n${replacement}`;
  assert.equal(splitBody(replacement)[0].kind, 'markdown');
  await validateDocument(wrap(edited), {originalBody, protectedRemovals:[list]});
  await assert.rejects(validateDocument(wrap(edited), {originalBody}), /read-only content/);
  await assert.rejects(validateDocument(wrap(replacement), {originalBody, protectedRemovals:[list]}), /read-only content/);
  for (const directive of ['4:3[label]', '4:3{key="value"}', ':note[label]']) {
    await assert.rejects(validateDocument(wrap(`${setup}\n${directive}\n`), {originalBody, protectedRemovals:[list]}));
  }
});
