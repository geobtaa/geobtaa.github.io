// Build-time only: the repository Markdown remains the source of truth.
import { readFile } from 'node:fs/promises';
import { posix } from 'node:path';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';

export const helpDocuments = [
  { slug: undefined, file: 'docs/CMS_USER_GUIDE.md', label: 'User guide' },
  { slug: 'blocks', file: 'docs/CMS_BLOCKS_GUIDE.md', label: 'Blocks' },
  { slug: 'testing-and-merging', file: 'docs/TESTING_AND_MERGING.md', label: 'Tests and merging' },
];
const repository = 'https://github.com/geobtaa/geobtaa.github.io/blob/main/';
export async function renderHelp(document, base = '/help/') {
  function rewriteLinks() {
    return tree => {
      function visit(node) {
        // These remain ordinary, useful Markdown links on GitHub. Only the
        // hosted Blocks guide replaces them with static visual examples.
        if (document.file === 'docs/CMS_BLOCKS_GUIDE.md' && node.type === 'paragraph' && node.children?.length === 1 && node.children[0].type === 'link') {
          const example = node.children[0].url.match(/^https:\/\/gin-editor\.pages\.dev\/help\/blocks\/#([a-z-]+)$/);
          if (example) {
            node.type = 'html';
            node.value = `<!-- block-example:${example[1]} -->`;
            delete node.children;
          }
        }
        if (['link', 'definition', 'image'].includes(node.type) && node.url && !/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(node.url)) {
          const [path, fragment] = node.url.split('#');
          const resolved = posix.normalize(posix.join(posix.dirname(document.file), path));
          const local = helpDocuments.find(item => item.file === resolved);
          node.url = (local ? `${base}${local.slug ? local.slug + '/' : ''}` : repository + resolved) + (fragment ? '#' + fragment : '');
        }
        node.children?.forEach(visit);
      }
      visit(tree);
      // Add presentation around the quick start without duplicating its Markdown.
      if (document.file === 'docs/CMS_USER_GUIDE.md') {
        const start = tree.children.findIndex(node => node.type === 'heading' && node.depth === 2 && node.children?.map(child => child.value || '').join('') === 'Workflow at a glance');
        if (start !== -1) {
          const next = tree.children.findIndex((node, index) => index > start && node.type === 'heading' && node.depth <= 2);
          tree.children.splice(next === -1 ? tree.children.length : next, 0, { type: 'html', value: '</section>' });
          tree.children.splice(start, 0, { type: 'html', value: '<section class="quick-guide" aria-labelledby="workflow-at-a-glance"><p class="quick-guide-label">Quick guide</p>' });
        }
      }
    };
  }
  const renderer = await createMarkdownProcessor({ remarkPlugins: [rewriteLinks] });
  return renderer.render(await readFile(document.file, 'utf8'));
}
