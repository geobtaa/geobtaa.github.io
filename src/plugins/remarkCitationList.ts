import type { Root } from 'mdast';
import type { Plugin } from 'unified';

/**
 * Pages with `citations: true` in frontmatter show each top-level paragraph as
 * a citation with a hanging indent. This keeps citation lists as plain
 * Markdown, so the CMS can edit them without a wrapper component.
 */
const remarkCitationList: Plugin<[], Root> = () => (tree, file) => {
  const frontmatter = (file.data as { astro?: { frontmatter?: Record<string, unknown> } }).astro?.frontmatter;
  if (frontmatter?.citations !== true) return;
  for (const node of tree.children) {
    if (node.type !== 'paragraph') continue;
    node.data = { ...node.data, hProperties: { ...(node.data?.hProperties || {}), className: ['citation'] } };
  }
};

export default remarkCitationList;
