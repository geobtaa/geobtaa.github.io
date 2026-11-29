import type { Root, RootContent } from 'mdast';
import type { MdxJsxFlowElement } from 'mdast-util-mdx-jsx';
import type { Plugin } from 'unified';

// The editor's Highlight block is two markers around ordinary content:
//   <CmsHighlight style="monthly" />  …any blocks…  <CmsHighlightEnd />
// Wrap the blocks between them in the highlight box and drop the markers.
// A start marker without an end runs to the end of the page.
const isMarker = (node: RootContent, name: string) => node.type === 'mdxJsxFlowElement' && node.name === name;

const remarkHighlightSections: Plugin<[], Root> = () => (tree) => {
  const children: RootContent[] = [];
  for (let index = 0; index < tree.children.length; index++) {
    const node = tree.children[index];
    if (isMarker(node, 'CmsHighlightEnd')) continue; // A stray end marker has nothing to close.
    if (!isMarker(node, 'CmsHighlight')) { children.push(node); continue; }
    const styleAttribute = (node as MdxJsxFlowElement).attributes.find(attribute => attribute.type === 'mdxJsxAttribute' && attribute.name === 'style');
    const style = styleAttribute?.value === 'gold' ? 'gold' : 'monthly';
    let end = tree.children.findIndex((candidate, position) => position > index && isMarker(candidate, 'CmsHighlightEnd'));
    if (end < 0) end = tree.children.length;
    children.push({
      type: 'highlightSection',
      data: { hName: 'div', hProperties: { className: ['cms-highlight', `cms-highlight-${style}`] } },
      children: tree.children.slice(index + 1, end),
    } as unknown as RootContent);
    index = end;
  }
  tree.children = children;
};

export default remarkHighlightSections;
