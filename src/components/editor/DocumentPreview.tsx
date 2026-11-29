import { ProtectedSource } from './ProtectedSource';
import { useEffect, useMemo, type ReactNode } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { splitBody } from './bodySegments';
import { richTextEditorOptions } from './richTextEditor';
import type { Project } from './editorTypes';
import './preview.css';
import { ContainedLinkCardsEditor } from './ContainedLinkCardsEditor';
import { parseHighlightMarker, type HighlightStyle } from './highlightMarkers';

function PreviewText({ content, apiBase, article }: { content: string; apiBase: string; article: boolean }) {
  const editor = useEditor({
    ...richTextEditorOptions(content, () => {}, apiBase, undefined, true, article),
    immediatelyRender: false,
  });
  useEffect(() => {
    editor?.commands.setContent(content, { contentType: 'markdown', emitUpdate: false });
  }, [content, editor]);
  return <EditorContent editor={editor} />;
}

function calendarDate(value?: string) {
  const calendar = value?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!calendar) return '';
  const date = new Date(`${calendar}T00:00:00Z`);
  return Number.isNaN(date.valueOf()) ? calendar : new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).format(date);
}

export function DocumentPreview({ project, area, apiBase }: { project: Project; area: string; apiBase: string }) {
  const segments = useMemo(() => splitBody(project.body, { format: project.filename.endsWith('.md') ? 'md' : 'mdx' }).filter(segment => segment.content.trim() && segment.protectedType !== 'setup'), [project.body, project.filename]);
  const article = area === 'posts' || area === 'updates';
  const showMeta = article || area === 'library';
  const authors = (project.authors || []).map(author => typeof author === 'string' ? author : author.name).filter(name => name.trim());
  const date = calendarDate(project.date);
  const renderSegment = (segment: typeof segments[number]) => segment.kind === 'protected'
    ? segment.legacyChipList || segment.legacyCardGrid ? <PreviewText key={segment.id} content={segment.content} apiBase={apiBase} article={article} /> : segment.containedLinkCards ? <ContainedLinkCardsEditor key={segment.id} source={segment.content} readOnly /> : <ProtectedSource key={segment.id} segment={segment} preview />
    : <PreviewText key={segment.id} content={segment.content} apiBase={apiBase} article={article} />;
  // Draw highlights as the site does: a box around the blocks between the markers, without the marker bars.
  const body: ReactNode[] = [];
  let box: { key: number; style: HighlightStyle; children: ReactNode[] } | null = null;
  const closeBox = () => { if (box) body.push(<div key={`highlight-${box.key}`} className={`preview-highlight preview-highlight-${box.style}`}>{box.children}</div>); box = null; };
  for (const segment of segments) {
    const marker = segment.kind === 'structured' ? parseHighlightMarker(segment.content) : null;
    if (marker?.marker === 'start') { closeBox(); box = { key: segment.id, style: marker.style, children: [] }; }
    else if (marker?.marker === 'end') closeBox();
    else (box ? box.children : body).push(renderSegment(segment));
  }
  closeBox();
  return <section id="document-preview" aria-label="Document preview">
    <p className="preview-notice">Preview of current content, including unsaved changes.</p>
    <article className="cms-preview">
      <header className="preview-header">
        {project.metadata?.hidePageTitle
          ? <p className="preview-meta">Page title hidden: {project.title || 'Untitled page'}</p>
          : <h1>{project.title || 'Untitled page'}</h1>}
        {showMeta && <div className="preview-meta">
          {authors.length > 0 && <span>By: {authors.join(', ')}</span>}
          {date && <time dateTime={project.date?.slice(0, 10)}>{date}</time>}
          {area === 'library' && project.metadata?.year && <span>Created: {project.metadata.year}</span>}
          {!!project.tags?.length && <ul className="preview-tags">{project.tags.map((tag, index) => <li key={index}>{tag}</li>)}</ul>}
        </div>}
        {area === 'library' && project.description && <p className="preview-summary">Summary: {project.description}</p>}
      </header>
      {body}
      {!segments.length && <p className="preview-meta">No body content yet.</p>}
    </article>
  </section>;
}
