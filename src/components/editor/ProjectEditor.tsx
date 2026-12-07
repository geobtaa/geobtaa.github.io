import { HELP_URL } from './help';
import { PageSetup, ProtectedSource } from './ProtectedSource';
import { FieldLabel } from './FieldLabel.ts';
import { preparePublicationCandidate } from '../../../editor/publicationCandidate.mjs';
import { PublicationStatus, type PublicationState } from './PublicationStatus';
import { publishedPageUrl, publicationApplied, publicationBlocksNewRequest, publicationCanResume } from './publicationProgress';
import { PublicationDialog } from './PublicationDialog';
import { UnpublishDialog } from './UnpublishDialog';
import { LibraryPublicationProgress } from './LibraryPublicationProgress';
import { setPendingImagePreviews, pendingImagePreview, type PendingImage } from './pendingImages';
import type { Project, PageMetadata } from './editorTypes';
import { DocumentPreview } from './DocumentPreview';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { RecoveryManager } from './RecoveryManager';
import { RecoveryFileOptions } from './RecoveryFileOptions';
import { useEditorNavigation, routeKey, type EditorRoute } from './editorNavigation';
import { useEditorRecovery, type EditorRecovery } from './useEditorRecovery';
import { downloadRecovery, groupRecoveryCopies, parseRecovery, recoveryFields, recoveryMatches, recoveryKey, restoreRecovery, type RecoveryCopy } from './editorRecovery';
import { ToolbarButton } from './ToolbarButton';
import { useEditor, useEditorState, EditorContent } from '@tiptap/react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { SimpleComponentFields } from './SimpleComponentBlock';
import { SIMPLE_COMPONENTS, createSimpleComponentMdx, emptySimpleFields, ensureSimpleComponentImport, simpleKindForNode, type SimpleKind } from './simpleComponents';
import { LinkAddressField } from './LinkAddressField';
import { normalizeLinkAddress } from './linkAddress';
import { COMPONENT_LINK_ERROR, isSafeComponentHref } from './componentLinkSafety';
import { splitBody, canRemoveProtected, visibleBodySegments, moveBodySegment, type BodySegment } from './bodySegments';
import { ContainedLinkCardsEditor } from './ContainedLinkCardsEditor';
import { MDX_COMPONENT_MESSAGE } from './contentSyntax';
import { richTextEditorOptions } from './richTextEditor';
import { createLinkCardMdx, ensureLinkCardImport } from './linkCardMdx';
import { createLinkButtonMdx, ensureLinkButtonImport, type LinkButtonFields } from './linkButtonMdx';
import { todayCalendar, postSlug } from '../../../editor/blog.mjs';
import { parseContent } from '../../../editor/content.mjs';
import { encodeContentPath, CONTENT_AREAS } from '../../../editor/contentAreas.mjs';
import { documentRoute, routeConflictMessage } from '../../../editor/contentRoutes.mjs';
import { PROGRAM_UPDATE_OUTLINE } from '../../../editor/programUpdates.mjs';
import { HIGHLIGHT_NODE, ensureHighlightImports, newHighlightMdx, parseHighlightMarker } from './highlightMarkers.ts';
import { COLLECTION_BLOCKS, COLLECTION_KINDS, collectionKindForNode, createCollectionMdx, emptyCollectionData, ensureCollectionImport, type CollectionKind } from './collectionMdx';

const API = import.meta.env.PUBLIC_PROJECT_EDITOR_API_URL || (import.meta.env.DEV ? 'http://127.0.0.1:8787' : '');
const CONFLICT = 'The saved version changed while you were editing. Your unsaved edits are still here. Download a backup before reopening the page; if an earlier publication just completed, try Save draft again.';

const DraftImages = createContext<{ area: string; filename: string; add: (image: PendingImage) => void } | null>(null);

type ProjectListItem = { unpublishedChanges?: boolean; hasDraft?: boolean; baselineExists?: boolean; name: string; path: string; sha?: string; route?: string; draft?: boolean; sidebarHidden?: boolean; visibilityKnown?: boolean; discovery?: 'provisional'; onMain?: boolean; mainBlob?: string; draftHint?: 'saved'|'review'|'unknown'|'none-observed'; needsReview?: boolean; candidateHeads?: string[] };
type ContentList = {entries:ProjectListItem[];branch:string;mainHead?:string;discovery?:'provisional';warnings?:string[]};
type ImageListItem = { name: string; path: string; sha: string; size?: number };
type AreaName = keyof typeof CONTENT_AREAS;
type ApiError = Error & { status?: number; suggestedFilename?: string; creationState?: string };
let sessionBlocked = false;

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  if (sessionBlocked && path !== '/api/session' && !path.startsWith('/api/auth/')) throw new Error('Sign in again and check your sign-in before continuing. Your edits remain in this tab.');
  const response = await fetch(`${API}${path}`, options);
  const data = await response.json().catch(() => null);
  const serverError = typeof data?.error === 'string' ? data.error
    : response.status >= 500 ? `The editor server couldn’t complete this request (error ${response.status}). Your edits are still in this tab. Try again in a moment, or download a backup.`
    : `Request failed (${response.status}).`;
  if (response.status === 401 || data?.code === 'access_denied') {
    sessionBlocked = true;
    window.dispatchEvent(new CustomEvent('cms-auth-required', { detail: typeof data?.error === 'string' ? data.error : 'Your editor session has expired. Sign in again.' }));
  }
  if (!response.ok) throw Object.assign(new Error(serverError), { status: response.status, suggestedFilename: typeof data?.suggestedFilename === 'string' ? data.suggestedFilename : undefined, creationState: data?.creationState === 'not-created' ? 'not-created' : data?.creationState === 'uncertain' ? 'uncertain' : undefined });
  if (!data || typeof data !== 'object') throw Object.assign(new Error('The server returned an unreadable response. The save outcome could not be confirmed.'), { status: 502 });
  return data;
}

// Separate invocations keep deployment reads outside the publication client's
// bounded request budget. A website-read failure must not discard a PR link.
const loadPublicationStatus = async (path: string, signal: AbortSignal, listOnly = false): Promise<PublicationState> => {
  let status: PublicationState & { mergeHead?: string; snapshotHead?: string };
  try { status = await api<typeof status>(path, { signal }); }
  catch (error) {
    if ((error as ApiError).status === 401 || (error as ApiError).status === 403) throw error;
    status = { state: 'checking', message: 'The request status could not be checked. Your saved work is safe.' };
  }
  if (listOnly && status.state !== 'merged') return status;
  const query = status.state === 'merged' && status.mergeHead && status.snapshotHead ? '?' + new URLSearchParams({ mergeHead: status.mergeHead, snapshotHead: status.snapshotHead }) : '';
  try {
    const website = await api<Pick<PublicationState, 'website' | 'mainDraft' | 'unpublishEnabled' | 'autoMergeEnabled' | 'deployment'>>(path.replace('/api/publish/', '/api/publication-status/') + query, { signal });
    return { ...status, website: website.website, mainDraft: website.mainDraft, unpublishEnabled: website.unpublishEnabled, autoMergeEnabled: website.autoMergeEnabled, deployment: website.deployment };
  } catch (error) {
    if ((error as ApiError).status === 401 || (error as ApiError).status === 403) throw error;
    return { ...status, website: { publication: 'unavailable' } };
  }
};
const loadListPublicationStatus = (path: string, signal: AbortSignal) => loadPublicationStatus(path, signal, true);



function ExternalLinkIcon() {
  return <svg className="external-link-icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true" focusable="false"><path d="M14 3h7v7M21 3 10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5" /></svg>;
}

// Full-width header shared with the help pages. The name is the page heading only when no document is open.
function ApplicationHeader({ compact = false, account }: { compact?: boolean; account?: React.ReactNode }) {
  return <header className="application-header">
    {compact ? <span className="application-name">BTAA-GIN Website Editor</span> : <h1 className="application-name">BTAA-GIN Website Editor</h1>}
    <nav className="application-header-links" aria-label="Editor links">
      <a href={HELP_URL} target="_blank" rel="noopener noreferrer" aria-label="User guide (opens in a new tab)">User guide <ExternalLinkIcon /></a>
      <a href={`${HELP_URL}blocks/`} target="_blank" rel="noopener noreferrer" aria-label="Blocks (opens in a new tab)">Blocks <ExternalLinkIcon /></a>
      <a href="https://gin.btaa.org/" target="_blank" rel="noopener noreferrer">gin.btaa.org <ExternalLinkIcon /></a>
      {account}
    </nav>
  </header>;
}

function slugify(value: string) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

type ImageFields = { src: string; alt: string; title?: string | null };

function RepositoryImagePicker({ initialImage, showCaption = true, onSelect, onClose: closePicker }: { initialImage?: ImageFields; showCaption?: boolean; onSelect: (src: string, alt: string, title: string) => void; onClose: () => void }) {
  const draftImages = useContext(DraftImages);
  // Filename alone cannot identify an upload's owner: reopening the same file
  // creates a new editing session. Only this picker lifetime may accept its result.
  const pickerSession = useRef({ active: true });
  useEffect(() => {
    const session = { active: true };
    pickerSession.current = session;
    return () => { session.active = false; };
  }, []);
  const onClose = () => {
    // Invalidate immediately, before unmount: a pending response must never
    // attach images to a dismissed picker or a later document/session.
    pickerSession.current.active = false;
    closePicker();
  };
  const [images, setImages] = useState<ImageListItem[]>([]);
  const [imageQuery, setImageQuery] = useState('');
  const [imagePage, setImagePage] = useState(0);
  const [imageSource, setImageSource] = useState(initialImage?.src || '');
  const [imageAlt, setImageAlt] = useState(initialImage?.alt || '');
  const [imageCaption, setImageCaption] = useState(initialImage?.title || '');
  const [decorative, setDecorative] = useState(initialImage ? !initialImage.alt : false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState('');
  const imageUrl = (path: string) => pendingImagePreview(path) || `${API}/api/images/file/${path.split('/').map(encodeURIComponent).join('/')}`;
  const openImagePicker = async () => {
    setImageError('');
    if (images.length) return;
    setImageBusy(true);
    try {
      const data = await api<{ images: ImageListItem[] }>(`/api/images${draftImages?.filename ? '?' + new URLSearchParams({ area: draftImages.area, filename: draftImages.filename }) : ''}`);
      setImages(data.images.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (err) { setImageError((err as Error).message); }
    finally { setImageBusy(false); }
  };
  const uploadImage = async (file?: File) => {
    if (!file) return;
    if (!draftImages?.filename) { setImageError('Save draft once before uploading an image. Your current edits will stay here.'); return; }
    const session = pickerSession.current;
    setImageBusy(true); setImageError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      if (!session.active) return;
      const uploaded = await api<PendingImage>('/api/images', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ area: draftImages.area, documentFilename: draftImages.filename, filename: file.name, mimeType: file.type, content: dataUrl.slice(dataUrl.indexOf(',') + 1) }),
      });
      if (!session.active) return;
      if (![uploaded.path, uploaded.filename, uploaded.mimeType, uploaded.content].every(value => typeof value === 'string' && value.length > 0)) throw new Error('The image response could not be verified. Select the file again.');
      draftImages.add(uploaded);
      setImages((current) => [...current.filter((image) => image.name !== uploaded.path), { ...uploaded, name: uploaded.path, sha: '' }].sort((a, b) => a.name.localeCompare(b.name)));
      setImageSource(`@images/${uploaded.path}`); setImageQuery(uploaded.path);
    } catch (err) { if (session.active) setImageError((err as Error).message); }
    finally { if (session.active) setImageBusy(false); }
  };
  const insertImage = () => {
    if (!imageSource.trim()) return setImageError('Select, upload, or enter an image source.');
    if (!decorative && !imageAlt.trim()) return setImageError('Enter alt text, or mark the image as decorative.');
    onSelect(imageSource, decorative ? '' : imageAlt, imageCaption);
    onClose();
  };
  useEffect(() => { void openImagePicker(); }, []);
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>('button')?.focus();
    return () => previous?.focus();
  }, []);
  const visibleImages = images.filter((image) => image.name.toLowerCase().includes(imageQuery.toLowerCase()));
  const pageCount = Math.max(1, Math.ceil(visibleImages.length / 6));
  const currentPage = Math.min(imagePage, pageCount - 1);
  const pageImages = visibleImages.slice(currentPage * 6, (currentPage + 1) * 6);
  useEffect(() => { setImagePage(0); }, [imageQuery]);
  return (
      <div ref={dialogRef} className="image-picker" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); onClose(); }
        if (event.key === 'Tab') {
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'));
          const first = items[0]; const last = items.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }} role="dialog" aria-modal="true" aria-labelledby="image-picker-title">
        <div className="image-picker-header"><h3 id="image-picker-title">{initialImage ? 'Edit image' : 'Insert repository image'}</h3><button type="button" onClick={() => onClose()} aria-label="Close image picker">×</button></div>
        <div className="image-picker-body">
          <section className="image-picker-fields" aria-label="Image details">
            <label><FieldLabel text="Image source" required /><input required value={imageSource} onChange={(event) => setImageSource(event.target.value)} placeholder="@images/example.png or https://…" /></label>
            {showCaption && <label>Caption<input value={imageCaption} onChange={(event) => setImageCaption(event.target.value)} /></label>}
            <label><FieldLabel text="Alt text" required={!decorative} /><input required={!decorative} value={imageAlt} disabled={decorative} onChange={(event) => setImageAlt(event.target.value)} /></label>
            <label className="checkbox"><input type="checkbox" checked={decorative} onChange={(event) => setDecorative(event.target.checked)} /> This image is decorative</label>
          </section>
          <section className="image-picker-library" aria-label="Choose image">
            <label>Upload a new image <span>PNG, JPEG, GIF, or WebP; maximum 5 MB</span><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" disabled={imageBusy} onChange={(event) => void uploadImage(event.target.files?.[0])} /></label>
            <p className="image-picker-note">Only images can be uploaded here. For a PDF, HTML slides or another document, send the file to a site maintainer. They'll add it to the website and send you a link to use. See "PDFs and other documents" in the user guide.</p>
            <label>Find an existing image<input type="search" value={imageQuery} onChange={(event) => setImageQuery(event.target.value)} placeholder="Filter by filename" /></label>
            {imageBusy && <p>Loading images…</p>}
            {!imageBusy && <div className="image-grid">{pageImages.map((image) => <button type="button" className={imageSource === `@images/${image.name}` ? 'selected' : ''} key={image.path} onClick={() => setImageSource(`@images/${image.name}`)}><img loading="lazy" src={imageUrl(image.name)} alt="" /><span>{image.name}</span></button>)}</div>}
            {!imageBusy && !visibleImages.length && <p>No matching images.</p>}
            {!imageBusy && pageCount > 1 && <nav className="image-pagination" aria-label="Image library pages">
              <button type="button" disabled={currentPage === 0} onClick={() => setImagePage(currentPage - 1)}>Previous</button>
              <span aria-live="polite">Page {currentPage + 1} of {pageCount}</span>
              <button type="button" disabled={currentPage === pageCount - 1} onClick={() => setImagePage(currentPage + 1)}>Next</button>
            </nav>}
          </section>
        </div>
        {imageError && <p className="message error" role="alert">{imageError}</p>}
        <div className="actions image-picker-actions"><button type="button" onClick={() => onClose()}>Cancel</button><button className="primary" type="button" disabled={imageBusy} onClick={insertImage}>{initialImage ? 'Apply changes' : 'Insert image'}</button></div>
      </div>
  );
}

type InsertedComponent = 'LinkCard' | 'LinkButton' | 'Highlight' | SimpleKind | CollectionKind;

function BlockInserter({ onInsert, onAddText, mdx }: { onInsert: (component: InsertedComponent, raw: string) => string | undefined; onAddText: (heading?: boolean) => void; mdx: boolean }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Dismiss outside presses directly: Safari can blur a menu button with a
    // null relatedTarget before firing its click, even for an inside press.
    const dismissOutside = (event: PointerEvent) => {
      const menu = menuRef.current;
      if (menu?.open && !menu.contains(event.target as globalThis.Node)) menu.open = false;
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, []);
  const [simpleDialog, setSimpleDialog] = useState<SimpleKind | null>(null);
  const [simpleFields, setSimpleFields] = useState(emptySimpleFields);
  const [simpleError, setSimpleError] = useState('');
  const [linkButtonDialog, setLinkButtonDialog] = useState(false);
  const [linkButtonFields, setLinkButtonFields] = useState<LinkButtonFields>({ text: '', href: '', variant: 'primary' });
  const [linkButtonError, setLinkButtonError] = useState('');
  const [linkCardDialog, setLinkCardDialog] = useState(false);
  const [linkCardTitle, setLinkCardTitle] = useState('');
  const [linkCardDescription, setLinkCardDescription] = useState('');
  const [linkCardHref, setLinkCardHref] = useState('');
  const [linkCardError, setLinkCardError] = useState('');
  const [collectionError, setCollectionError] = useState('');

  const closeMenu = () => { if (menuRef.current) menuRef.current.open = false; };
  const restoreFocus = () => menuRef.current?.querySelector('summary')?.focus({ preventScroll: true });
  const closeSimple = () => { setSimpleDialog(null); restoreFocus(); };
  const closeButton = () => { setLinkButtonDialog(false); restoreFocus(); };
  const closeCard = () => { setLinkCardDialog(false); restoreFocus(); };
  const insertSimpleComponent = () => {
    if (!simpleDialog) return;
    if (!simpleFields.text.trim() || (simpleDialog === 'card' && !simpleFields.title.trim())) return setSimpleError(simpleDialog === 'card' ? 'Enter a title and message.' : simpleDialog === 'badge' ? 'Enter badge text.' : 'Enter a message.');
    const error = onInsert(simpleDialog, createSimpleComponentMdx(simpleDialog, simpleFields));
    if (error) return setSimpleError(error);
    setSimpleDialog(null); setSimpleFields(emptySimpleFields()); setSimpleError('');
  };
  const insertLinkButton = () => {
    const fields = { ...linkButtonFields, text: linkButtonFields.text.trim(), href: normalizeLinkAddress(linkButtonFields.href) };
    if (!fields.text || !fields.href) return setLinkButtonError('Enter button text and a URL.');
    if (!isSafeComponentHref(fields.href)) return setLinkButtonError(COMPONENT_LINK_ERROR);
    const error = onInsert('LinkButton', createLinkButtonMdx(fields));
    if (error) return setLinkButtonError(error);
    setLinkButtonDialog(false); setLinkButtonFields({ text: '', href: '', variant: 'primary' }); setLinkButtonError('');
  };
  const insertLinkCard = () => {
    const fields = { title: linkCardTitle.trim(), description: linkCardDescription.trim(), href: normalizeLinkAddress(linkCardHref) };
    if (!fields.title || !fields.href) return setLinkCardError('Enter a title and URL.');
    if (!isSafeComponentHref(fields.href)) return setLinkCardError(COMPONENT_LINK_ERROR);
    const error = onInsert('LinkCard', createLinkCardMdx(fields));
    if (error) return setLinkCardError(error);
    setLinkCardDialog(false); setLinkCardTitle(''); setLinkCardDescription(''); setLinkCardHref(''); setLinkCardError('');
  };
  const menuButton = (label: string, open: () => void) => <button type="button" disabled={!mdx} onClick={() => { closeMenu(); open(); }}>{label}</button>;
  const simpleButton = (kind: SimpleKind) => menuButton(SIMPLE_COMPONENTS[kind].label, () => { setSimpleDialog(kind); setSimpleFields(emptySimpleFields()); setSimpleError(''); });
  const collectionButton = (kind: CollectionKind) => menuButton(COLLECTION_BLOCKS[kind].label, () => setCollectionError(onInsert(kind, createCollectionMdx(kind, emptyCollectionData(kind))) || ''));
  return <aside className="block-inserter" aria-label="Add a new block after this block">
    <details ref={menuRef} name="add-content-block" className="block-inserter-menu" onKeyDown={(event) => {
      if (event.key === 'Escape') { event.preventDefault(); closeMenu(); restoreFocus(); }
    }} onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as globalThis.Node)) closeMenu(); }}>
      <summary>＋ Add block below</summary>
      <div className="block-menu-list" onMouseDown={(event) => {
        // WebKit can return focus to the text editor before an option's click.
        // Keep focus here so onBlur does not close the menu before activation.
        event.preventDefault();
      }}>
        <button type="button" onClick={() => { closeMenu(); onAddText(); }}>Text</button>
        <button type="button" onClick={() => { closeMenu(); onAddText(true); }}>Heading</button>
        {!mdx && <p>{MDX_COMPONENT_MESSAGE}</p>}
        {/* Grouped by purpose: set apart, links and galleries, lists and figures. */}
        <hr />
        {menuButton('Highlight', () => setCollectionError(onInsert('Highlight', newHighlightMdx()) || ''))}
        {simpleButton('callout')}
        {simpleButton('card')}
        {collectionButton('cardGrid')}
        <hr />
        {menuButton('Link Card', () => { setLinkCardDialog(true); setLinkCardError(''); })}
        {menuButton('Link Button', () => { setLinkButtonDialog(true); setLinkButtonError(''); })}
        {collectionButton('linkShowcase')}
        {collectionButton('imageShowcase')}
        <hr />
        {collectionButton('chipList')}
        {collectionButton('metrics')}
        {simpleButton('badge')}
      </div>
    </details>
      {collectionError && <p className="message error" role="alert">{collectionError}</p>}
      {simpleDialog && <div className="link-card-dialog simple-component-dialog" role="dialog" aria-modal="true" aria-labelledby="simple-component-dialog-title" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); closeSimple(); }
        if (event.key === 'Tab') {
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, [contenteditable="true"]'));
          if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
        }
      }}>
        <div className="dialog-header"><h3 id="simple-component-dialog-title">Insert {SIMPLE_COMPONENTS[simpleDialog].label}</h3><button type="button" onClick={closeSimple} aria-label="Close component dialog">×</button></div>
        <SimpleComponentFields autoFocus kind={simpleDialog} fields={simpleFields} onChange={(key, value) => setSimpleFields((current) => ({ ...current, [key]: value }))} />
        {simpleError && <p className="message error" role="alert">{simpleError}</p>}
        <div className="actions"><button type="button" onClick={closeSimple}>Cancel</button><button className="primary" type="button" onClick={insertSimpleComponent}>Insert {SIMPLE_COMPONENTS[simpleDialog].label}</button></div>
      </div>}
      {linkButtonDialog && <div className="link-card-dialog" role="dialog" aria-modal="true" aria-labelledby="link-button-dialog-title" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); closeButton(); }
        if (event.key === 'Tab') {
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select'));
          if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
        }
      }}>
        <div className="dialog-header"><h3 id="link-button-dialog-title">Insert Link Button</h3><button type="button" onClick={closeButton} aria-label="Close Link Button dialog">×</button></div>
        <label><FieldLabel text="Button text" required /><input autoFocus required value={linkButtonFields.text} onChange={(event) => setLinkButtonFields({ ...linkButtonFields, text: event.target.value })} /></label>
        <LinkAddressField required value={linkButtonFields.href} onChange={(href) => setLinkButtonFields((current) => ({ ...current, href }))} />
        <label>Appearance<select value={linkButtonFields.variant} onChange={(event) => setLinkButtonFields({ ...linkButtonFields, variant: event.target.value as LinkButtonFields['variant'] })}>
          <option value="primary">Primary</option><option value="secondary">Secondary</option><option value="minimal">Minimal</option>
        </select></label>
        {linkButtonError && <p className="message error" role="alert">{linkButtonError}</p>}
        <div className="actions"><button type="button" onClick={closeButton}>Cancel</button><button className="primary" type="button" onClick={insertLinkButton}>Insert Link Button</button></div>
      </div>}
      {linkCardDialog && <div className="link-card-dialog" role="dialog" aria-modal="true" aria-labelledby="link-card-dialog-title" onKeyDown={(event) => {
        if (event.key === 'Escape') { event.preventDefault(); closeCard(); }
        if (event.key === 'Tab') {
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, textarea'));
          if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
        }
      }}>
        <div className="dialog-header"><h3 id="link-card-dialog-title">Insert Link Card</h3><button type="button" onClick={closeCard} aria-label="Close Link Card dialog">×</button></div>
        <label><FieldLabel text="Title" required /><input autoFocus required value={linkCardTitle} onChange={(event) => setLinkCardTitle(event.target.value)} /></label>
        <label>Description<textarea rows={3} value={linkCardDescription} onChange={(event) => setLinkCardDescription(event.target.value)} /></label>
        <LinkAddressField required value={linkCardHref} onChange={setLinkCardHref} />
        {linkCardError && <p className="message error" role="alert">{linkCardError}</p>}
        <div className="actions"><button type="button" onClick={closeCard}>Cancel</button><button className="primary" type="button" onClick={insertLinkCard}>Insert Link Card</button></div>
      </div>}
  </aside>;
}

function RichTextEditor({ initialValue, onChange, structured = false, onRemove, startAsHeading = false }: { onRemove?: () => void; structured?: boolean; initialValue: string; onChange: (value: string) => void; startAsHeading?: boolean }) {
  const [imagePicker, setImagePicker] = useState<{ image?: ImageFields; position?: number; select?: (source: string) => void } | null>(null);
  // Image Showcase entries open the same picker; thumbnails need no alt text.
  const chooseImage = (current: string, select: (source: string) => void) => setImagePicker({ image: { src: current, alt: '' }, select });
  const editor = useEditor({ ...richTextEditorOptions(initialValue, onChange, API, (position, image) => setImagePicker({ position, image }), false, true, chooseImage), editable: !structured, immediatelyRender: false });
  // A block added with "Heading" starts as Heading 2 with the cursor ready.
  const startHeading = useRef(startAsHeading);
  useEffect(() => {
    if (!editor || !startHeading.current) return;
    startHeading.current = false;
    editor.chain().focus().setHeading({ level: 2 }).run();
  }, [editor]);
  const active = useEditorState({
    editor,
    selector: ({ editor }) => {
      const headingLevel = ([1, 2, 3, 4, 5, 6] as const).find((level) => editor?.isActive('heading', { level }));
      return {
        textStyle: headingLevel ? `heading-${headingLevel}` : 'paragraph',
        bold: editor?.isActive('bold') ?? false,
        italic: editor?.isActive('italic') ?? false,
        strike: editor?.isActive('strike') ?? false,
        code: editor?.isActive('code') ?? false,
        link: editor?.isActive('link') ?? false,
        blockquote: editor?.isActive('blockquote') ?? false,
        codeBlock: editor?.isActive('codeBlock') ?? false,
        bulletList: editor?.isActive('bulletList') ?? false,
        orderedList: editor?.isActive('orderedList') ?? false,
        table: editor?.isActive('table') ?? false,
        canUndo: editor?.can().undo() ?? false,
        canRedo: editor?.can().redo() ?? false,
      };
    },
  });

  if (!editor) return null;
  const simpleKind = simpleKindForNode(editor.state.doc.firstChild?.type.name || '');
  const collectionKind = collectionKindForNode(editor.state.doc.firstChild?.type.name || '');
  const link = () => {
    const previous = editor.getAttributes('link').href || '';
    const href = window.prompt('Link URL (example.com or /path/)', previous);
    if (href === null) return;
    if (!href) editor.chain().focus().unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: href === previous ? href : normalizeLinkAddress(href) }).run();
  };
  const setTextStyle = (value: string) => {
    if (value === 'paragraph') return editor.chain().focus().setParagraph().run();
    const level = Number(value.replace('heading-', '')) as 1 | 2 | 3 | 4 | 5 | 6;
    return editor.chain().focus().setHeading({ level }).run();
  };

  return (
    <div className={structured ? 'component-editor' : 'rich-editor'}>
      {!structured && <div className="toolbar" role="toolbar" aria-label="Rich text formatting">
        <ToolbarButton action="Undo" disabled={!active?.canUndo} onClick={() => editor.chain().focus().undo().run()} />
        <ToolbarButton action="Redo" disabled={!active?.canRedo} onClick={() => editor.chain().focus().redo().run()} />
        <span className="toolbar-separator" aria-hidden="true" />
        <select aria-label="Text style" value={active?.textStyle || 'paragraph'} onChange={(event) => setTextStyle(event.target.value)}>
          <option value="paragraph">Paragraph</option>
          <option value="heading-1">Heading 1</option>
          <option value="heading-2">Heading 2</option>
          <option value="heading-3">Heading 3</option>
          <option value="heading-4">Heading 4</option>
          <option value="heading-5">Heading 5</option>
          <option value="heading-6">Heading 6</option>
        </select>
        <ToolbarButton action="Bold" aria-pressed={active?.bold} onClick={() => editor.chain().focus().toggleBold().run()} />
        <ToolbarButton action="Italic" aria-pressed={active?.italic} onClick={() => editor.chain().focus().toggleItalic().run()} />
        <ToolbarButton action="Strike" aria-pressed={active?.strike} onClick={() => editor.chain().focus().toggleStrike().run()} />
        <ToolbarButton action="Code" aria-pressed={active?.code} onClick={() => editor.chain().focus().toggleCode().run()} />
        <ToolbarButton action="Link" aria-pressed={active?.link} onClick={link} />
        <ToolbarButton action="Bullets" aria-pressed={active?.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()} />
        <ToolbarButton action="Numbered" aria-pressed={active?.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()} />
        <ToolbarButton action="Quote" aria-pressed={active?.blockquote} onClick={() => editor.chain().focus().toggleBlockquote().run()} />
        <ToolbarButton action="Code block" aria-pressed={active?.codeBlock} onClick={() => editor.chain().focus().toggleCodeBlock().run()} />
        <ToolbarButton action="Divider" onClick={() => editor.chain().focus().setHorizontalRule().run()} />
        <ToolbarButton action="Line break" onClick={() => editor.chain().focus().setHardBreak().run()} />
        <ToolbarButton action="Image" onClick={() => setImagePicker({})} />
        <ToolbarButton action="Table" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
        {active?.table && <>
          <span className="toolbar-separator" aria-hidden="true" />
          <ToolbarButton action="Add row" onClick={() => editor.chain().focus().addRowAfter().run()} />
          <ToolbarButton action="Delete row" onClick={() => editor.chain().focus().deleteRow().run()} />
          <ToolbarButton action="Add column" onClick={() => editor.chain().focus().addColumnAfter().run()} />
          <ToolbarButton action="Delete column" onClick={() => editor.chain().focus().deleteColumn().run()} />
          <ToolbarButton action="Delete table" onClick={() => editor.chain().focus().deleteTable().run()} />
        </>}
      </div>}
      <EditorContent editor={editor} />
      {!structured && <div className="text-block-footer">
        <button type="button" className="link-button component-remove" title="Remove this Text block and all its content" onClick={onRemove}>Remove Text block</button>
      </div>}
      {structured && onRemove && <button type="button" className="link-button component-remove" onClick={onRemove}>Remove {editor.state.doc.firstChild?.type.name === HIGHLIGHT_NODE ? 'highlight marker' : collectionKind ? COLLECTION_BLOCKS[collectionKind].label : simpleKind ? SIMPLE_COMPONENTS[simpleKind].label : editor.state.doc.firstChild?.type.name === 'linkButtonBlock' ? 'Link Button' : 'Link Card'}</button>}
      {imagePicker && <RepositoryImagePicker initialImage={imagePicker.image} showCaption={!imagePicker.select} onClose={() => setImagePicker(null)} onSelect={(src, alt, title) => {
        if (imagePicker.select) imagePicker.select(src);
        else if (imagePicker.position !== undefined) editor.chain().focus().setNodeSelection(imagePicker.position).updateAttributes('image', { src, alt, title }).run();
        else editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'image', attrs: { src, alt, title } }).run();
      }} />}

    </div>
  );
}

function BodyEditor({ initialValue, onChange, format = 'mdx' }: { initialValue: string; onChange: (value: string, removal?: { source: string; undo?: boolean }) => void; format?: 'md' | 'mdx' }) {
  const [segments, setSegments] = useState(() => splitBody(initialValue, { format }));
  // Segment IDs survive local edits/moves, preserving TipTap selection and undo.
  // Reparsing can reuse IDs for different blocks, so insertion advances this key.
  const [segmentSession, setSegmentSession] = useState(0);
  const [emptyEditorId, setEmptyEditorId] = useState<number | null>(initialValue.trim() ? null : 0);
  const segmentsRef = useRef(segments);
  const bodyRoot = useRef<HTMLDivElement>(null);
  const blockRows = useRef(new Map<number, HTMLDivElement>());
  const pendingMove = useRef<{ id: number; direction: -1 | 1 } | null>(null);
  const pendingRemovalFocus = useRef<{ id: number | null } | null>(null);
  const headingBlockIds = useRef(new Set<number>());
  const [removedBlock, setRemovedBlock] = useState<{ segment: BodySegment } | null>(null);
  const [moveNotice, setMoveNotice] = useState('');
  useEffect(() => {
    const moved = pendingMove.current;
    if (!moved) return;
    const row = blockRows.current.get(moved.id);
    const button = row?.querySelector<HTMLButtonElement>(`[data-move="${moved.direction}"]`);
    (button && !button.disabled ? button : row)?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
    pendingMove.current = null;
  }, [segments]);
  useEffect(() => {
    const focus = pendingRemovalFocus.current;
    if (!focus) return;
    pendingRemovalFocus.current = null;
    const row = focus.id === null ? null : blockRows.current.get(focus.id);
    const target = row || bodyRoot.current?.querySelector<HTMLElement>('.empty-body summary');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }, [segments]);
  const move = (id: number, direction: -1 | 1) => {
    const next = moveBodySegment(segmentsRef.current, id, direction, emptyEditorId);
    if (next === segmentsRef.current) return;
    setRemovedBlock(null);
    pendingMove.current = { id, direction };
    segmentsRef.current = next; setSegments(next);
    onChange(next.map((segment) => segment.content).join(''));
    const visible = visibleBodySegments(next, emptyEditorId);
    setMoveNotice(`Block moved ${direction === -1 ? 'up' : 'down'} to position ${visible.findIndex((segment) => segment.id === id) + 1} of ${visible.length}.`);
  };
  const update = (id: number, content: string) => {
    const current = segmentsRef.current;
    if (!content.trim() && current.find((segment) => segment.id === id)?.kind === 'markdown') setEmptyEditorId(id);
    const previous = current.find((segment) => segment.id === id)?.content || '';
    const leading = previous.match(/^(?:\r?\n)+/)?.[0] || '';
    const trailing = previous.match(/(?:\r?\n)+$/)?.[0] || '';
    const bounded = `${content.startsWith('\n') ? '' : leading}${content}${content.endsWith('\n') ? '' : trailing}`;
    const next = current.map((segment) => segment.id === id ? { ...segment, content: bounded } : segment);
    segmentsRef.current = next;
    setSegments(next);
    onChange(next.map((segment) => segment.content).join(''));
  };
  const insertComponent = (afterId: number, component: InsertedComponent, raw: string): string | undefined => {
    if (format !== 'mdx') return MDX_COMPONENT_MESSAGE;
    const current = segmentsRef.current;
    const index = current.findIndex((segment) => segment.id === afterId);
    const before = current.slice(0, index + 1).map((segment) => segment.content).join('');
    const after = current.slice(index + 1).map((segment) => segment.content).join('');
    const prefix = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const suffix = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const body = `${before}${prefix}${raw}${suffix}${after}`;
    const ensured = component === 'Highlight' ? ensureHighlightImports(body) : COLLECTION_KINDS.includes(component as CollectionKind) ? ensureCollectionImport(body, component as CollectionKind) : component === 'LinkButton' ? ensureLinkButtonImport(body) : component === 'LinkCard' ? ensureLinkCardImport(body) : ensureSimpleComponentImport(body, component as SimpleKind);
    if ('error' in ensured && typeof ensured.error === 'string') return ensured.error;
    setRemovedBlock(null);
    const next = splitBody(ensured.content, { format });
    setEmptyEditorId(null); segmentsRef.current = next; setSegments(next);
    setMoveNotice('Block added.');
    setSegmentSession((session) => session + 1);
    onChange(ensured.content);
  };
  const removeBlock = (id: number) => {
    const current = segmentsRef.current;
    const index = current.findIndex(segment => segment.id === id);
    const segment = current[index];
    if (!segment || segment.kind === 'protected' && !canRemoveProtected(segment, format)) return;
    const visible = visibleBodySegments(current, emptyEditorId).filter(segment => segment.protectedType !== 'setup');
    const visibleIndex = visible.findIndex(segment => segment.id === id);
    const neighbor = visible[visibleIndex + 1] || visible[visibleIndex - 1];
    pendingRemovalFocus.current = { id: neighbor?.id ?? null };
    setRemovedBlock({ segment });
    if (emptyEditorId === id) setEmptyEditorId(null);
    // Preserve a Markdown separator so imports, components, and paragraphs on
    // either side cannot run together when the removed block held their spacing.
    const newline = current.some(segment => segment.content.includes('\r\n')) ? '\r\n' : '\n';
    const next = current.map(segment => segment.id === id ? { id, kind: 'markdown' as const, content: newline.repeat(2) } : segment);
    segmentsRef.current = next; setSegments(next);
    setMoveNotice(`${segment.kind === 'markdown' ? 'Text block' : 'Block'} removed. Undo removal is available.`);
    onChange(next.map((segment) => segment.content).join(''), segment.kind === 'protected' ? { source: segment.content } : undefined);
  };
  const undoRemoval = () => {
    if (!removedBlock) return;
    const current = segmentsRef.current;
    const { segment } = removedBlock;
    const next = current.map(currentSegment => currentSegment.id === segment.id ? segment : currentSegment);
    if (segment.kind === 'markdown' && !segment.content.trim()) setEmptyEditorId(segment.id);
    pendingRemovalFocus.current = { id: segment.id };
    segmentsRef.current = next; setSegments(next); setRemovedBlock(null);
    setMoveNotice('Block restored.');
    onChange(next.map((segment) => segment.content).join(''), segment.kind === 'protected' ? { source: segment.content, undo: true } : undefined);
  };
  const addTextBlock = (afterId: number, heading = false) => {
    const current = segmentsRef.current;
    setRemovedBlock(null);
    const id = Math.max(-1, ...current.map((segment) => segment.id)) + 1;
    const index = current.findIndex((segment) => segment.id === afterId);
    const next = [...current.slice(0, index + 1), { id, kind: 'markdown' as const, content: current.length ? '\n\n' : '' }, ...current.slice(index + 1)];
    segmentsRef.current = next; setSegments(next); setEmptyEditorId(id);
    if (heading) headingBlockIds.current.add(id);
    setMoveNotice(heading ? 'Heading added.' : 'Text block added.');
  };
  // Keep whitespace separators in the source without displaying them as empty editors.
  const visibleSegments = visibleBodySegments(segments, emptyEditorId);
  const contentSegments = visibleSegments.filter(segment => segment.protectedType !== 'setup');
  const lastSegmentId = segments.at(-1)?.id ?? -1;
  // Tint the blocks between highlight markers so editors can see what the box holds.
  const inHighlight = new Set<number>();
  let openHighlight: number | null = null;
  for (const segment of visibleSegments) {
    const marker = segment.kind === 'structured' ? parseHighlightMarker(segment.content) : null;
    if (marker?.marker === 'start') openHighlight = segment.id;
    else if (marker?.marker === 'end') openHighlight = null;
    else if (openHighlight !== null) inHighlight.add(segment.id);
  }
  return <div className="body-editor" ref={bodyRoot}>
    <PageSetup segments={segments} />
    <p className="block-move-note">Move blocks with the arrow buttons. Adjacent text blocks may merge into one text block when you reopen the page; their content stays in order. Read-only blocks stay in place.</p>
    <p className="block-move-status" role="status">{moveNotice}</p>
    {openHighlight !== null && <p className="message error" role="status">A highlight on this page has no "Highlight ends" bar, so it runs to the end of the page. Undo the removal, or add a new Highlight and remove its extra start bar.</p>}
    {removedBlock && <div className="block-removal-notice">
      <span>{removedBlock.segment.kind === 'markdown' ? 'Text block' : 'Block'} removed.</span>
      <button type="button" onClick={undoRemoval}>Undo removal</button>
    </div>}
    {visibleSegments.map((segment, index) => segment.protectedType === 'setup' ? null : <div className={`block-row${inHighlight.has(segment.id) ? ' in-highlight' : ''}`} tabIndex={-1} ref={(row) => { if (row) blockRows.current.set(segment.id, row); else blockRows.current.delete(segment.id); }} key={`${segmentSession}:${segment.id}`}>
      {segment.kind === 'protected'
        ? segment.legacyChipList || segment.legacyCardGrid
          ? <RichTextEditor structured initialValue={segment.content} onChange={content => update(segment.id, content)} />
          : segment.containedLinkCards
          ? <ContainedLinkCardsEditor source={segment.content} onChange={content => update(segment.id, content)} />
          : <div><ProtectedSource segment={segment} />{canRemoveProtected(segment, format) && <button type="button" className="remove-protected" onClick={() => removeBlock(segment.id)}>Remove original block</button>}</div>
        : <RichTextEditor startAsHeading={headingBlockIds.current.delete(segment.id)} onRemove={() => removeBlock(segment.id)} structured={segment.kind === 'structured'} initialValue={segment.content} onChange={(content) => update(segment.id, content)} />}
      <div className="block-controls"><div className="block-controls-sticky">
        <BlockInserter mdx={format === 'mdx'} onInsert={(component, raw) => insertComponent(segment.id, component, raw)} onAddText={(heading) => addTextBlock(segment.id, heading)} />
        {segment.kind !== 'protected' && <div className="block-move-buttons" role="group" aria-label={`Move block ${index + 1}`}>
          <button type="button" data-move="-1" aria-label="Move block up" title="Move block up" disabled={!visibleSegments[index - 1] || visibleSegments[index - 1].kind === 'protected'} onClick={() => move(segment.id, -1)}>↑</button>
          <button type="button" data-move="1" aria-label="Move block down" title="Move block down" disabled={!visibleSegments[index + 1] || visibleSegments[index + 1].kind === 'protected'} onClick={() => move(segment.id, 1)}>↓</button>
        </div>}
      </div></div>
    </div>)}
    {!contentSegments.length && <div className="empty-body">
      <p>No content blocks. Add a block to continue.</p>
      <BlockInserter mdx={format === 'mdx'} onInsert={(component, raw) => insertComponent(lastSegmentId, component, raw)} onAddText={(heading) => addTextBlock(lastSegmentId, heading)} />
    </div>}
  </div>;
}

function ConversionPreviewBlock({ segment }: { segment: BodySegment }) {
  const { content } = segment;
  const protectedBlock = segment.kind === 'protected';
  const editor = useEditor({ ...richTextEditorOptions(protectedBlock ? '' : content, () => {}, API, undefined, true), editable: false, immediatelyRender: false });
  return protectedBlock
    ? <ProtectedSource segment={segment} />
    : <div className="rich-editor"><EditorContent editor={editor} /></div>;
}

function parseTagsInput(value: string) {
  return value.split(',').map((tag) => tag.trim()).filter(Boolean);
}

function BlogMetadata({ project, onChange, fields, blog = false }: { project: Project; onChange: (project: Project) => void; fields: readonly string[]; blog?: boolean }) {
  const show = (field: string) => fields.includes(field);
  const dateRequired = blog && (!project.sha || project.frontmatterFields?.includes('date') === true || !!project.date);
  const [coverPicker, setCoverPicker] = useState<string | null>(null);
  const authors = project.authors || [];
  const tags = project.tags || [];
  const [tagsText, setTagsText] = useState(() => tags.join(', '));
  const tagsKey = JSON.stringify(tags);
  useEffect(() => {
    // Preserve the draft's commas and spaces while typing so React does not
    // remove the delimiter or move the caret between consecutive keystrokes.
    setTagsText((current) => JSON.stringify(parseTagsInput(current)) === tagsKey ? current : tags.join(', '));
  }, [tagsKey]);
  const cover = project.cover;
  return <>
    {show('date') && <label><FieldLabel text={blog ? 'Publication date' : 'Date'} required={dateRequired} /><input required={dateRequired} type="date" value={project.date || ''} onChange={(event) => onChange({ ...project, date: event.target.value })} /></label>}
    {show('excerpt') && <label>Excerpt<textarea rows={3} value={project.excerpt || ''} onChange={(event) => onChange({ ...project, excerpt: event.target.value })} /></label>}
    {show('authors') && <fieldset className="metadata-group"><legend>Authors</legend>
      {authors.map((author, index) => <div className="metadata-row" key={index}>
        <label><FieldLabel text={`Author ${index + 1}`} required /><input required value={typeof author === 'string' ? author : author.name} onChange={(event) => onChange({ ...project, authors: authors.map((item, at) => at === index ? typeof item === 'string' ? event.target.value : { ...item, name: event.target.value } : item) })} /></label>
        <button type="button" onClick={() => onChange({ ...project, authors: authors.filter((_, at) => at !== index) })}>Remove author {index + 1}</button>
      </div>)}
      <button type="button" onClick={() => onChange({ ...project, authors: [...authors, { name: '' }] })}>Add author</button>
    </fieldset>}
    {show('tags') && <label>Tags<input value={tagsText} placeholder="maps, history, aerial imagery" onChange={(event) => {
      setTagsText(event.target.value);
      onChange({ ...project, tags: parseTagsInput(event.target.value) });
    }} onBlur={() => setTagsText(tags.join(', '))} /><span>Separate tags with commas.</span></label>}
    {show('cover') && <fieldset className="metadata-group"><legend>Cover image</legend>
      {cover ? <>
        {('light' in cover && !('image' in cover) ? ['light', 'dark'] : ['image']).map((field) => <div key={field}>
          <label><FieldLabel text={`${field === 'image' ? 'Image' : `${field} image`} URL or repository path`} required /><input required value={String(cover[field] || '')} placeholder="@images/example.png or https://…" onChange={(event) => onChange({ ...project, cover: { ...cover, [field]: event.target.value } })} /></label>
          <button type="button" onClick={() => setCoverPicker(field)}>Choose or upload {field === 'image' ? 'image' : `${field} image`}</button>
        </div>)}
        <label>Cover alt text<input value={cover.alt || ''} onChange={(event) => onChange({ ...project, cover: { ...cover, alt: event.target.value } })} /></label>
        <label>Cover caption<input value={cover.caption || ''} onChange={(event) => onChange({ ...project, cover: { ...cover, caption: event.target.value } })} /></label>
        <button type="button" onClick={() => onChange({ ...project, cover: null })}>Remove cover</button>
      </> : <button type="button" onClick={() => onChange({ ...project, cover: { image: '', alt: '' } })}>Add cover image</button>}
      <p>Uploads stay in this browser until Save draft saves referenced images with this document.</p>
    </fieldset>}
    {coverPicker && <RepositoryImagePicker showCaption={false} onClose={() => setCoverPicker(null)} onSelect={(image, alt) => { onChange({ ...project, cover: { ...cover, [coverPicker]: image, alt } }); setCoverPicker(null); }} />}
  </>;
}

function PageMetadataControls({ area, project, onChange }: { area: AreaName; project: Project; onChange: (project: Project) => void }) {
  const metadata = project.metadata || {};
  const sidebar = metadata.sidebar || {};
  const toc = metadata.tableOfContents;
  const set = <K extends keyof PageMetadata>(key: K, value: PageMetadata[K]) => onChange({ ...project, metadata: { ...metadata, [key]: value }, ...(key === 'sidebar' ? { sidebarHidden: (value as PageMetadata['sidebar'])?.hidden === true } : {}) });
  const setSidebar = (key: 'label' | 'order' | 'hidden', value: string | number | boolean | undefined) => set('sidebar', { ...sidebar, [key]: value });
  const isYearArea = ['library', 'scholarship'].includes(area) || metadata.year != null;
  const sharing = (metadata.head || []).map((item, index) => ({ item, index })).filter(({ item }) => item.tag === 'meta' && (item.attrs?.property === 'og:image' || item.attrs?.name === 'twitter:image'));
  return <>
    {isYearArea && <label>Year<input type="number" min={1800} max={2100} value={metadata.year ?? ''} onChange={(event) => set('year', event.target.value === '' ? null : Number(event.target.value))} /></label>}
    {(area === 'workgroups' || metadata.committee != null || metadata.members != null) && <fieldset className="metadata-group"><legend>Working group</legend>
      <label>Committee<input value={metadata.committee || ''} onChange={(event) => set('committee', event.target.value || null)} /></label>
      <label>Lead<input value={metadata.lead || ''} onChange={(event) => set('lead', event.target.value || null)} /></label>
      <label>Active dates<input value={metadata.dates_active || ''} onChange={(event) => set('dates_active', event.target.value || null)} placeholder="May 2025 – October 2026" /></label>
      {(metadata.members || []).map((member, index) => <div className="metadata-row" key={index}>
        <label>Member {index + 1}<input value={member} onChange={(event) => set('members', metadata.members!.map((value, at) => at === index ? event.target.value : value))} /></label>
        <button type="button" onClick={() => set('members', metadata.members!.filter((_, at) => at !== index))}>Remove member {index + 1}</button>
      </div>)}
      <button type="button" onClick={() => set('members', [...(metadata.members || []), ''])}>Add member</button>
    </fieldset>}
    <details className="metadata-group page-settings"><summary>Page settings</summary>
      <p>Options marked “site default” follow the site’s settings. Choosing the matching option without that label fixes the setting for this page, even if the site default changes.</p>
      <label>Page layout<select value={metadata.template ?? ''} onChange={(event) => set('template', event.target.value || null)}>
        <option value="">Document (site default)</option><option value="doc">Document</option><option value="splash">Splash</option>
      </select></label>
      <label>Page heading<select value={metadata.hidePageTitle == null ? '' : String(metadata.hidePageTitle)} onChange={(event) => set('hidePageTitle', event.target.value === '' ? null : event.target.value === 'true')}>
        <option value="">Show (site default)</option><option value="false">Show</option><option value="true">Hide</option>
      </select></label>
      <label>Table of contents<select value={toc == null ? '' : typeof toc === 'object' ? 'custom' : String(toc)} onChange={(event) => set('tableOfContents', event.target.value === '' ? null : event.target.value === 'custom' ? { minHeadingLevel: 2, maxHeadingLevel: 3 } : event.target.value === 'true')}>
        <option value="">{metadata.template === 'splash' ? 'Hide (splash layout)' : 'Show (site default)'}</option><option value="true">Show</option><option value="false">Hide</option><option value="custom">Choose heading levels</option>
      </select></label>
      {toc && typeof toc === 'object' && <div className="metadata-row">
        <label>Minimum heading level<input type="number" min={1} max={6} value={toc.minHeadingLevel ?? 2} onChange={(event) => set('tableOfContents', { ...toc, minHeadingLevel: Number(event.target.value) })} /></label>
        <label>Maximum heading level<input type="number" min={1} max={6} value={toc.maxHeadingLevel ?? 3} onChange={(event) => set('tableOfContents', { ...toc, maxHeadingLevel: Number(event.target.value) })} /></label>
      </div>}
      <label>Site search<select value={metadata.pagefind == null ? '' : String(metadata.pagefind)} onChange={(event) => set('pagefind', event.target.value === '' ? null : event.target.value === 'true')}>
        <option value="">Include (site default)</option><option value="true">Include</option><option value="false">Exclude</option>
      </select></label>
      <fieldset className="metadata-group"><legend>Navigation</legend>
        <label>Navigation label<input value={sidebar.label ?? ''} onChange={(event) => setSidebar('label', event.target.value || undefined)} /></label>
        <label>Navigation order<input type="number" value={sidebar.order ?? ''} onChange={(event) => setSidebar('order', event.target.value === '' ? undefined : Number(event.target.value))} /></label>
        <label>Navigation visibility<select value={sidebar.hidden === undefined ? '' : String(sidebar.hidden)} onChange={(event) => setSidebar('hidden', event.target.value === '' ? undefined : event.target.value === 'true')}>
          <option value="">Show in navigation (site default)</option><option value="false">Show in navigation</option><option value="true">Hide from navigation</option>
        </select></label>
      </fieldset>
      {(area === 'conference' || metadata.banner != null) && <fieldset className="metadata-group"><legend>Announcement banner</legend>
        {metadata.banner ? <>
          <label>Banner content (HTML supported)<textarea rows={3} value={metadata.banner.content} onChange={(event) => set('banner', { ...metadata.banner!, content: event.target.value })} /></label>
          <button type="button" onClick={() => set('banner', null)}>Remove banner</button>
        </> : <button type="button" onClick={() => set('banner', { content: '' })}>Add banner</button>}
      </fieldset>}
      {(area === 'conference' || sharing.length > 0) && <fieldset className="metadata-group"><legend>Social sharing images</legend>
        {sharing.map(({ item, index }) => <div key={index}>
          <label>{item.attrs?.property === 'og:image' ? 'Open Graph image URL' : 'Twitter image URL'}<input value={String(item.attrs?.content || '')} onChange={(event) => set('head', metadata.head!.map((tag, at) => at === index ? { ...tag, attrs: { ...tag.attrs, content: event.target.value } } : tag))} /></label>
          <button type="button" onClick={() => set('head', metadata.head!.filter((_, at) => at !== index))}>Remove sharing image {index + 1}</button>
        </div>)}
        {!sharing.length && <button type="button" onClick={() => set('head', [...(metadata.head || []), { tag: 'meta', attrs: { property: 'og:image', content: '' } }, { tag: 'meta', attrs: { name: 'twitter:image', content: '' } }])}>Add social sharing images</button>}
      </fieldset>}
    </details>
  </>;
}

function freshEntry(area: AreaName): Project {
  const article = area === 'posts' || area === 'updates';
  return { filename: '', content: '', title: '', description: '', draft: true, body: '', date: article ? todayCalendar() : '', excerpt: '', authors: area === 'updates' ? [{ name: 'BTAA-GIN Staff' }] : [], tags: area === 'updates' ? ['Program Updates'] : [], cover: null, metadata: {}, frontmatterFields: [] };
}

export default function ProjectEditor() {
  const [projects, setProjects] = useState<ProjectListItem[]>([]);
  const [listWarnings, setListWarnings] = useState<string[]>([]);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [listStale, setListStale] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [area, setArea] = useState<AreaName | null>(null);
  const [busy, setBusyState] = useState(false);
  // Navigation callbacks must see an operation start before React rerenders;
  // leaving during a save would detach its result from the document being saved.
  const busyRef = useRef(false);
  const setBusy = (value: boolean) => { busyRef.current = value; setBusyState(value); };
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<string | null | undefined>(undefined);
  const [workspace, setWorkspace] = useState('');
  const [route, setRoute] = useState<EditorRoute>({ area: null });
  const [baseline, setBaseline] = useState<Project | null>(null);
  const [selectedRecovery, setSelectedRecovery] = useState('');
  const [recoveryManager, setRecoveryManager] = useState<string | null>(null);
  const [resumeRequest, setResumeRequest] = useState<{ copy: RecoveryCopy; scope: string } | null>(null);
  const [restoringChanges, setRestoringChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const recoveryRef = useRef<EditorRecovery | null>(null);
  const requestSequence = useRef(0);
  // BodyEditor consumes initialValue on mount. Advance only when replacing the
  // body wholesale (open/restore/conversion), not on typing or ordinary saves,
  // which must preserve the mounted editors and their undo/selection state.
  const [bodyEditorSession, setBodyEditorSession] = useState(0);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [suggestedFilename, setSuggestedFilename] = useState('');
  const [showUpdateStarter, setShowUpdateStarter] = useState(false);
  const [showConversionPreview, setShowConversionPreview] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [publicationActionTarget, setPublicationActionTarget] = useState<HTMLSpanElement | null>(null);
  const [publicationVersion, setPublicationVersion] = useState(0);
  const [publicationInfo, setPublicationInfo] = useState<PublicationState>();
  const [publicationIssue, setPublicationIssue] = useState('');
  const [publicationConfirmation, setPublicationConfirmation] = useState<{ action: 'publish' | 'unpublish'; head: string; loaded: string; existing?: PublicationState }>();
  const [autoMergeAvailable, setAutoMergeAvailable] = useState(false);
  const recentPublications = useRef(new Set<string>());
  const refreshedDeployments = useRef(new Set<string>());
  const deploymentListRead = useRef(0);
  useEffect(() => { recentPublications.current.clear(); refreshedDeployments.current.clear(); }, [viewer]);
  const [submittedPR, setSubmittedPR] = useState<{ path: string; status: PublicationState }>();
  const [authIssue, setAuthIssue] = useState('');
  const [checkingSignIn, setCheckingSignIn] = useState(false);
  // Catalogs only: no editable document, verification, token, or persistent storage.
  const listScope = typeof viewer === 'string' ? JSON.stringify([typeof location === 'undefined' ? '' : location.origin, API, workspace, viewer.toLowerCase()]) : null;
  const listMemory = useRef<{scope:string|null;epoch:number;areas:Map<AreaName,ContentList>}>({scope:null,epoch:0,areas:new Map()});
  // Clearing rows alone is insufficient: the epoch also invalidates in-flight
  // reads, so a response from before sign-out/auth loss cannot refill the cache.
  if (listMemory.current.scope !== listScope) listMemory.current = {scope:listScope,epoch:listMemory.current.epoch+1,areas:new Map()};
  const showList = (data: ContentList) => { setProjects(data.entries); setListWarnings(data.warnings || []); };
  const clearListMemory = () => { listMemory.current.areas.clear(); listMemory.current.epoch++; setProjects([]); setListWarnings([]); setListRefreshing(false); setListStale(false); };
  type LeavePrompt = { leave: () => void; backedUp: boolean; message: string };
  const [leavePrompt, setLeavePrompt] = useState<LeavePrompt | null>(null);
  const leavePromptRef = useRef<LeavePrompt | null>(null);
  const showLeavePrompt = (prompt: LeavePrompt | null) => { leavePromptRef.current = prompt; setLeavePrompt(prompt); };
  const dirty = project !== null && JSON.stringify(project) !== savedSnapshot;
  useEffect(() => {
    if (publicationConfirmation && (dirty || publicationConfirmation.loaded !== JSON.stringify(project))) setPublicationConfirmation(undefined);
  }, [dirty, project, publicationConfirmation]);
  const isBlog = area === 'posts';
  const isUpdate = area === 'updates';
  const isArticle = isBlog || isUpdate;
  const canLeave = (leave: () => void) => {
    if (busyRef.current && project) return false;
    const backedUp = recoveryRef.current?.flush();
    if (!dirty) return true;
    if (!leavePromptRef.current) showLeavePrompt({ leave, backedUp: !!backedUp,
      message: !recoveryRef.current?.hasChanges
        ? 'This new page has not been saved to the website. If you leave now, this empty page will be closed.'
        : backedUp
          ? 'You have unsaved changes. If you leave now, we will keep a recovery copy in this browser so you can return to your work. Your changes have not been saved to the website.'
          : 'You have unsaved changes. We could not keep a recovery copy in this browser. If you leave now, your changes may be lost. Your changes have not been saved to the website. Keep editing to download a backup first.',
    });
    return false;
  };
  const leaveEditor = () => {
    const prompt = leavePromptRef.current;
    if (!prompt || busyRef.current) return;
    const backedUp = recoveryRef.current?.flush();
    if (prompt.backedUp && recoveryRef.current?.hasChanges && !backedUp) {
      showLeavePrompt({ ...prompt, backedUp: false, message: 'You have unsaved changes. We could not keep a recovery copy in this browser. If you leave now, your changes may be lost. Your changes have not been saved to the website. Keep editing to download a backup first.' });
      return;
    }
    showLeavePrompt(null); prompt.leave();
  };
  const activateRoute = async (next: EditorRoute) => {
    // Sequence identifies this activation, even when navigating away and back
    // to the same filename; epoch independently identifies the cache/auth scope.
    // Both must still match before a response becomes editable state.
    const sequence = ++requestSequence.current;
    const epoch = listMemory.current.epoch;
    const remembered = next.area ? listMemory.current.areas.get(next.area) : undefined;
    setArea(next.area); setRoute(next); setProject(null); setBaseline(null);
    if (next.area !== area) { setProjects([]); setListWarnings([]); }
    if (remembered && !next.filename) showList(remembered);
    setListStale(!!remembered && !next.filename); setListRefreshing(false);
    setPreviewMode(false); setPublicationConfirmation(undefined); setPublicationInfo(undefined); setPublicationIssue(''); setAutoMergeAvailable(false);
    setRecoveryManager(null);
    setResumeRequest(null);
    setNotice(''); setError(''); setSuggestedFilename(''); setSelectedRecovery(''); setShowConversionPreview(false); setShowUpdateStarter(false);
    if (!next.area) { setBusy(false); return; }
    setBusy(!!next.filename || !!next.draftId || !remembered);
    setListRefreshing(!!remembered && !next.filename && !next.draftId);
    try {
      const [list, loaded] = await Promise.all([
        // Opening a document needs its authoritative response, not a second
        // verification of the entire list. Refresh on list/new-entry routes.
        next.filename ? Promise.resolve(null) : api<ContentList>(`/api/content/${next.area}`),
        next.filename ? api<Project>(`/api/content/${next.area}/${encodeURIComponent(next.filename)}`) : Promise.resolve(null),
      ]);
      if (sequence !== requestSequence.current || epoch !== listMemory.current.epoch) return;
      if (list) { listMemory.current.areas.set(next.area,list); showList(list); setListStale(false); }
      const entry = loaded || (next.draftId ? freshEntry(next.area) : null);
      if (entry) {
        setPendingImagePreviews(entry.assets);
        setProject(entry); setBaseline(entry); setSavedSnapshot(loaded ? JSON.stringify(entry) : '');
        setShowUpdateStarter(!loaded && next.area === 'updates');
        setBodyEditorSession(session => session + 1);
      }
    } catch (error) { if (sequence === requestSequence.current) setError((error as Error).message); }
    finally { if (sequence === requestSequence.current) { setBusy(false); setListRefreshing(false); } }
  };
  const navigation = useEditorNavigation({ enabled: typeof viewer === 'string', activate: next => { void activateRoute(next); }, canLeave, onError: setError });
  const recoveryScope = typeof viewer === 'string' ? JSON.stringify([API, workspace, viewer.toLowerCase()]) : null;
  const recovery = useEditorRecovery({ scope: recoveryScope, route, project, baseline });
  recoveryRef.current = recovery;
  useEffect(() => {
    const required = (event: Event) => { recoveryRef.current?.flush(); clearListMemory(); setAuthIssue((event as CustomEvent<string>).detail); };
    window.addEventListener('cms-auth-required', required);
    return () => window.removeEventListener('cms-auth-required', required);
  }, []);
  useEffect(() => {
    if (!dirty && !(busy && project)) return;
    // returnValue also supports browsers that still require the legacy signal.
    const warn = (event: BeforeUnloadEvent) => { recoveryRef.current?.flush(); event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy, !!project]);

  const sortedProjects = useMemo(() => [...projects].sort((a, b) => a.name.localeCompare(b.name)), [projects]);

  const config = area ? CONTENT_AREAS[area] : null;
  const refreshDeployedList = async (nextArea: AreaName, path: string, status: PublicationState) => {
    if (!status.snapshotHead) return;
    const key = `${path}:${status.snapshotHead}`;
    if (refreshedDeployments.current.has(key)) return;
    refreshedDeployments.current.add(key); recentPublications.current.add(path);
    const sequence = requestSequence.current, epoch = listMemory.current.epoch, read = ++deploymentListRead.current;
    // Several rows may report deployment together. Only the newest refresh may
    // replace the list; route/scope checks also keep it out of another screen.
    try {
      const data = await api<ContentList>(`/api/content/${nextArea}`);
      if (sequence !== requestSequence.current || epoch !== listMemory.current.epoch || read !== deploymentListRead.current) return;
      listMemory.current.areas.set(nextArea, data); showList(data); setListStale(false);
    } catch { if (sequence === requestSequence.current && epoch === listMemory.current.epoch) setListStale(true); }
  };

  const loadList = async (nextArea: AreaName) => {
    const sequence = requestSequence.current, epoch = listMemory.current.epoch;
    setBusy(true); setError('');
    try {
      const data = await api<ContentList>(`/api/content/${nextArea}`);
      if (sequence !== requestSequence.current || epoch !== listMemory.current.epoch) return;
      listMemory.current.areas.set(nextArea,data); showList(data); setListStale(false);
    } catch (err) { if (sequence === requestSequence.current) { setListStale(true); setError((err as Error).message); } }
    finally { if (sequence === requestSequence.current) setBusy(false); }
  };

  useEffect(() => {
    void api<{ authenticated: boolean; login?: string; workspace?: string }>('/api/session')
      .then((session) => {
        sessionBlocked = !session.authenticated;
        setWorkspace(session.workspace || 'geobtaa/geobtaa.github.io#cms-drafts-v1');
        setViewer(session.authenticated ? (session.login || 'GitHub user') : null);
      })
      .catch((err) => { setViewer(null); setError((err as Error).message); });
  }, []);

  const checkSignIn = async () => {
    setCheckingSignIn(true);
    try {
      const session = await api<{ authenticated: boolean; login?: string; workspace?: string }>('/api/session');
      if (!session.authenticated) throw new Error('Sign-in is still required. Complete sign-in in the other tab, then check again.');
      // Keep the form mounted on expiry, but never resume its saves/recovery
      // under a different account or repository workspace.
      if (session.login?.toLowerCase() !== viewer?.toLowerCase() || (session.workspace || 'geobtaa/geobtaa.github.io#cms-drafts-v1') !== workspace) throw new Error(`Sign in as ${viewer} in the same workspace to resume these edits. A different account or workspace is currently signed in. You can download your unsaved edits below.`);
      sessionBlocked = false; setAuthIssue(''); setError('');
    } catch (err) { sessionBlocked = true; setAuthIssue((err as Error).message); }
    finally { setCheckingSignIn(false); }
  };
  const authenticationPanel = authIssue && <aside className="message error" role="alert" aria-label="Sign-in required">
    <p>{authIssue}</p><p>Your edits and editor state remain in this tab. Sign in in a separate tab, then return here.</p>
    <a target="_blank" rel="noopener noreferrer" href={`${API}/api/auth/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`} onClick={() => recoveryRef.current?.flush()}>Sign in again with GitHub</a>{' '}
    <button type="button" disabled={checkingSignIn} onClick={() => void checkSignIn()}>{checkingSignIn ? 'Checking sign-in…' : 'Check sign-in'}</button>{' '}
    {project && <button type="button" onClick={() => { const copy = recovery.currentCopy(); if (copy) downloadRecovery(copy); }}>Download unsaved edits</button>}
  </aside>;

  const logout = async () => {
    const leave = async () => {
      try { await api('/api/auth/logout', { method: 'POST' }); }
      catch (error) { setError((error as Error).message); return; }
      navigation.replace({ area: null });
      clearListMemory();
      setArea(null); setRoute({ area: null }); setProject(null); setBaseline(null); setProjects([]); setViewer(null); setNotice(''); setError('');
    };
    if (canLeave(() => { void leave(); })) await leave();
  };

  const open = (filename: string) => { if (area) navigation.navigate({ area, filename }); };
  const create = () => { if (area) navigation.navigate({ area, draftId: crypto.randomUUID() }); };
  const selectArea = (nextArea: AreaName | null) => navigation.navigate({ area: nextArea });

  const save = async (alternative?: string) => {
    if (!project || !area || !config || busy || authIssue) return;
    if (!project.title.trim()) return setError('Title is required.');
    const slug = project.sha ? project.filename.replace(/\.mdx?$/, '') : slugify(project.filename || project.title);
    if (!isArticle && !slug) return setError('Enter a title or filename before saving.');
    const filename = project.sha ? project.filename : `${slug}.mdx`;
    const creatingArticle = isArticle && !project.sha;
    // A reload must not turn an ignored recovery prompt into a new creation.
    const priorAttempt = project.creationAttempt || recovery.copies.find(copy => routeKey(copy.route) === routeKey(route) && copy.fields.creationAttempt)?.fields.creationAttempt;
    const attempt = creatingArticle ? priorAttempt || { id: crypto.randomUUID(), filename: alternative || `${postSlug(project.title)}.mdx` } : undefined;
    if (attempt) {
      const pending = { ...project, creationAttempt: attempt };
      // Persist identity before sending: a lost response/reload must retry the
      // original creation, even if the title has since changed, not create a duplicate.
      if (!recovery.flush(pending)) return setError('Article creation has not started because its retry information could not be saved on this device. Enable browser storage and try again, or download your unsaved edits.');
      setProject(pending);
    }
    if (!project.sha && !creatingArticle) {
      const route = documentRoute(`${area}/${filename}`);
      const conflict = projects.find(item => item.name === filename || (item.route ?? (item.visibilityKnown === false ? undefined : documentRoute(`${area}/${item.name}`))) === route);
      if (conflict) return setError(routeConflictMessage(route, conflict.path));
    }
    setBusy(true); setSaving(true); setError(''); setNotice('');
    try {
      // Only adopt a verified continuation of the exact draft we opened. Never
      // reload form fields: newer local edits, uploads and undo remain intact.
      let saveRevision = project;
      if (project.hasDraft && publicationInfo?.number) {
        const fresh = await api<Project>(`/api/content/${area}/${encodeContentPath(filename)}`);
        if (fresh.resumeHead === project.head && fresh.resumeSourceSha === project.sha) {
          saveRevision = { ...project, sha: fresh.sha, head: fresh.head, resumeHead: fresh.resumeHead, content: fresh.content };
        }
      }
      const saved = await api<Project & { commitSha: string; replayed?: boolean }>(creatingArticle ? `/api/content/${area}` : `/api/content/${area}/${encodeURIComponent(filename)}`, {
        method: creatingArticle ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: project.date ?? '', excerpt: project.excerpt ?? '', authors: project.authors ?? [], tags: project.tags ?? [], cover: project.cover ?? null, draft: project.draft, metadata: project.metadata,
          ...(isArticle ? { suggestedFilename: alternative } : {}),
          ...(attempt ? { creationId: attempt.id, creationFilename: attempt.filename, creationRetry: !!priorAttempt } : {}),
          ...(isUpdate ? { convertProgramUpdate: project.convertProgramUpdate === true } : {}),
          title: project.title,
          description: project.description,
          body: project.body,
          protectedRemovals: project.protectedRemovals,
          head: saveRevision.head,
          resumeHead: saveRevision.resumeHead,
          assets: project.assets,
          sha: saveRevision.sha,
          originalContent: saveRevision.content,
        }),
      });
      if (!saved.sha || typeof saved.sha !== 'string' || !saved.commitSha || typeof saved.commitSha !== 'string' || typeof saved.content !== 'string' || typeof saved.body !== 'string' || typeof saved.title !== 'string' || (attempt && saved.filename !== attempt.filename)) throw new Error('The save response did not identify the committed document. Its outcome could not be confirmed.');
      const confirmed = { ...project, ...saved, filename: saved.filename || filename, draft: saved.draft ?? project.draft, creationAttempt: undefined, assets: [], protectedRemovals: undefined };
      // A replay can confirm an earlier creation rather than today's form.
      // Keep later field edits dirty against the confirmed GitHub baseline;
      // clear recovery only after the response identifies a committed document.
      if (project.protectedRemovals?.length) setBodyEditorSession(session => session + 1);
      const confirmedFields = recoveryFields(confirmed);
      const laterEdits = Object.fromEntries(Object.entries(recoveryFields(project)).filter(([key, value]) => !['filename', 'creationAttempt', 'assets'].includes(key) && JSON.stringify(value) !== JSON.stringify(confirmedFields[key as keyof typeof confirmedFields])));
      const next = saved.replayed ? { ...confirmed, ...laterEdits } : confirmed;
      recovery.saved();
      const savedRoute: EditorRoute = { area, filename: next.filename };
      navigation.replace(savedRoute); setRoute(savedRoute);
      setProject(next); setBaseline(confirmed); setSavedSnapshot(JSON.stringify(confirmed)); setSuggestedFilename('');
      setShowConversionPreview(false); setShowUpdateStarter(false);
      setNotice(saved.replayed ? 'Your page was already created. Any later edits are still here. Review them, then choose Save draft.' : '');
      await loadList(area);
    } catch (err) {
      const failure = err as ApiError;
      if (attempt && failure.creationState === 'not-created') { const pending = { ...project, creationAttempt: undefined }; setProject(pending); recovery.flush(pending); }
      setSuggestedFilename(attempt && failure.creationState !== 'not-created' ? '' : failure.suggestedFilename || '');
      const message = (err as Error).message;
      setError(attempt && failure.creationState !== 'not-created' ? `${message} Creation is not confirmed. Use Retry creation safely to check the original request; do not create another article.` : !isArticle && message.includes('since you opened it') ? CONFLICT : message);
    } finally { setSaving(false); setBusy(false); }
  };

  const requestPublicationConfirmation = (action: 'publish' | 'unpublish', head = project?.head, existing?: PublicationState) => {
    if (!project || !head || !/^[a-f0-9]{40}$/.test(head) || dirty || busy || authIssue || !autoMergeAvailable || (action === 'publish' && !project.hasDraft)) return;
    if (publicationBlocksNewRequest(publicationInfo) && !(publicationCanResume(publicationInfo) && head === publicationInfo?.selectedHead && action === (publicationInfo.action || 'publish'))) return;
    // Capture the immutable revision and loaded form together. Status refreshes
    // or concurrent saves must never substitute another revision after consent.
    setPublicationConfirmation({ action, head, loaded: JSON.stringify(project), existing });
  };

  const setAutomaticPublication = async (status: PublicationState, enabled: boolean) => {
    if (!area || !project || busy) return;
    setBusy(true); setError(''); setNotice(''); setPublicationIssue('');
    const path = `/api/publish/${area}/${encodeContentPath(project.filename)}`;
    try {
      const result = await api<PublicationState>(path, { method: 'POST', body: JSON.stringify({ autoMerge: enabled, head: status.selectedHead, snapshotHead: status.snapshotHead, action: status.action || 'publish' }) });
      setSubmittedPR({ path, status: result }); recentPublications.current.add(path);
      if (!enabled) setNotice(result.state === 'merged' ? 'This update was already accepted for deployment and could not be cancelled. The website update still needs verification.' : `Automatic ${status.action === 'unpublish' ? 'unpublishing' : 'publishing'} cancelled. Your saved work is still available.`);
    } catch (error) { setPublicationIssue(`${enabled ? 'Authorization' : 'Cancellation'} could not be confirmed. This action may still complete. ${(error as Error).message}`); }
    finally { setBusy(false); setPublicationVersion(value => value + 1); }
  };

  const publish = async (selectedHead = project?.head, action: 'publish' | 'unpublish' = 'publish', automatically = false) => {
    if (!area || !project || !project.head || (action === 'publish' && !project.hasDraft) || dirty || busy) return;
    setBusy(true); setError(''); setNotice('');
    setPublicationIssue('');
    try {
      const path = `/api/publish/${area}/${encodeContentPath(project.filename)}`;
      if (action === 'unpublish' && !project.hasDraft) {
        const initialized = await api<{ head: string; document: Project }>(path, { method: 'POST', body: JSON.stringify({ action, initialize: true, expectedSha: project.sha, expectedHead: project.head, resumeHead: project.resumeHead }) });
        const document = initialized.document;
        if (!/^[a-f0-9]{40}$/.test(initialized.head || '') || document?.hasDraft !== true || !/^[a-f0-9]{40}$/.test(document.sha || '') || !/^[a-f0-9]{40}$/.test(document.head || '') || document.filename !== project.filename || document.content !== project.content) throw new Error('The saved page changed during preparation. Reopen it before unpublishing. Your work is safe.');
        const next = { ...project, ...document };
        setProject(next); setBaseline(next); setSavedSnapshot(JSON.stringify(next));
        selectedHead = initialized.head;
      }
      const prepared = await api<{ head: string; content: string; assets: Record<string, string>; action?: 'publish' | 'unpublish' }>(path, { method: 'POST', body: JSON.stringify({ head: selectedHead, action, prepare: true }) });
      if (prepared.head !== selectedHead || (prepared.action || 'publish') !== action) throw new Error('The selected saved revision changed. Your edits remain here.');
      const candidate = preparePublicationCandidate(prepared, project.filename);
      const result = await api<PublicationState>(path, { method: 'POST', body: JSON.stringify({ head: selectedHead, action, candidate }) });
      if (!Number.isInteger(result.number) || !['pr-open', 'closed', 'merged'].includes(result.state)) throw new Error('Publishing could not be confirmed. Your saved draft is safe. Wait for the status to update before trying again.');
      recentPublications.current.add(path);
      setSubmittedPR({ path, status: { ...result, autoMerge: result.autoMerge ?? null } });
      if (automatically && result.state === 'pr-open') {
        // Submission and merge authorization are distinct: authorize only the
        // snapshot returned for this selected revision/action, never a later head.
        const authorized = await api<PublicationState>(path, { method: 'POST', body: JSON.stringify({ autoMerge: true, head: selectedHead, snapshotHead: result.snapshotHead, action }) });
        setSubmittedPR({ path, status: authorized });
      }
      setNotice('');
    } catch (err) { setPublicationIssue(`Submission could not be confirmed. Your saved work is safe. ${(err as Error).message}`); }
    finally { setBusy(false); setPublicationVersion(value => value + 1); }
  };

  const confirmPublication = () => {
    const selected = publicationConfirmation;
    if (!project || !selected) return;
    setPublicationConfirmation(undefined);
    // Recheck at the click boundary as well as in the effect/disabled UI;
    // a render or asynchronous status update must not leave stale consent usable.
    if (busy || dirty || authIssue || !autoMergeAvailable || selected.loaded !== JSON.stringify(project)) return;
    if (selected.existing) void setAutomaticPublication(selected.existing, true);
    else void publish(selected.head, selected.action, true);
  };

  const entryCopies = recovery.copies.filter(copy => routeKey(copy.route) === routeKey(route));
  const candidate = entryCopies.find(copy => copy.id === selectedRecovery) || entryCopies[0];
  const staleRecovery = !!candidate && (!project || !recoveryMatches(project, candidate));
  const restore = async (copy: RecoveryCopy, fromFile = false) => {
    if (!project || !area || busyRef.current || recovery.hasChanges || !recoveryScope || authIssue) {
      if (fromFile) throw new Error('Save your current edits and check your sign-in before restoring a backup.');
      return;
    }
    setRestoringChanges(true);
    setBusy(true); setError('');
    try {
      // Recovery is a separate local revision, not an authoritative document.
      // Recheck GitHub and, for browser copies, the stored record before applying
      // it. Conflicting file imports leave the current editor untouched.
      if (!fromFile) {
        const stored = parseRecovery(window.localStorage.getItem(recoveryKey(recoveryScope, copy.id)) || '');
        if (!stored || stored.revision !== copy.revision) { recovery.refresh(); throw new Error('These unsaved changes were updated or removed in another tab. Review the latest version before restoring.'); }
      }
      const fresh = route.filename ? await api<Project>(`/api/content/${area}/${encodeURIComponent(route.filename)}`) : project;
      if (!route.filename) await api(`/api/content/${area}`);
      if (!recoveryMatches(fresh, copy)) {
        if (fromFile) throw new Error('The saved page has changed since this backup was made. Your current page has not been replaced. Keep the file and ask a maintainer to help compare the versions.');
        setProject(fresh); setBaseline(fresh); setSavedSnapshot(JSON.stringify(fresh)); setBodyEditorSession(session => session + 1);
        throw new Error('Someone saved a newer version of this page. The latest version is open below. Your unsaved changes have been kept separately. Download a backup to compare and copy your edits into the latest version.');
      }
      const recovered = restoreRecovery(fresh, route, copy);
      setPendingImagePreviews(recovered.assets);
      if (!fromFile) recovery.restored(copy);
      setBaseline(fresh); setSavedSnapshot(fresh.sha ? JSON.stringify(fresh) : ''); setProject(recovered);
      setShowUpdateStarter(false); setShowConversionPreview(false); setBodyEditorSession(session => session + 1);
      setNotice('Your restored changes are shown below but are not saved yet. Review them, then choose Save draft.');
    } catch (error) { if (fromFile) throw error; setError((error as Error).message); }
    finally { setRestoringChanges(false); setBusy(false); }
  };
  useEffect(() => {
    if (!resumeRequest || busy) return;
    setResumeRequest(null);
    if (project && !authIssue && recoveryScope === resumeRequest.scope && routeKey(route) === routeKey(resumeRequest.copy.route)) {
      void restore(resumeRequest.copy);
    }
  }, [resumeRequest, busy, project, authIssue, recoveryScope, route]);
  const resumeEditing = (copy: RecoveryCopy) => {
    if (!recoveryScope || busyRef.current || authIssue) return;
    if (navigation.navigate(copy.route)) {
      setSelectedRecovery(copy.id);
      setResumeRequest({ copy, scope: recoveryScope });
    }
  };
  const discardRecovery = (copy: RecoveryCopy) => {
    if (window.confirm(`Discard unsaved changes for “${copy.fields.title || copy.route.filename || 'Untitled page'}” kept on ${new Date(copy.savedAt).toLocaleString()}? This permanently removes only this local version of these edits. You cannot undo this. Other unsaved versions are kept. Your saved draft and the published page will not change.`)) recovery.discard(copy);
  };
  const storageWarning = recovery.storageError && <p className="message error" role="alert">{recovery.storageError}{recovery.hasChanges && <button type="button" className="link-button" onClick={() => { const copy = recovery.currentCopy(); if (copy) downloadRecovery(copy); }}>Download unsaved edits</button>}</p>;
  const manageRecovery = (reason: string) => setRecoveryManager(reason);
  const recoveryTools = recoveryManager !== null && <RecoveryManager
    copies={project ? entryCopies : recovery.copies} reason={recoveryManager}
    canResume={copy => !busy && !authIssue && (project ? !recovery.hasChanges && recoveryMatches(project, copy) : routeKey(copy.route) !== routeKey(route))}
    onResume={copy => { setRecoveryManager(null); if (project) void restore(copy); else resumeEditing(copy); }}
    onBackup={downloadRecovery} onDiscard={discardRecovery} onClose={() => setRecoveryManager(null)} />;
  const recoveryPanel = <>
    {storageWarning}
    {recoveryTools}
    {recovery.hasChanges && <p className="recovery-status" role="status">{recovery.status === 'saved' ? 'Unsaved changes kept in this browser only.' : recovery.status === 'error' ? 'Browser backup is unavailable.' : 'Keeping unsaved changes in this browser…'}</p>}
    {candidate && <aside className="recovery-notice" aria-label="Recover unsaved edits">
      <h2>Unsaved changes available</h2>
      <p>You have changes from an earlier editing session that weren't saved.</p>
      <div className="actions">
        <button type="button" className="primary" disabled={busy || !!authIssue} onClick={() => {
          if (staleRecovery) manageRecovery('Someone saved a newer version of this page. Your changes have not been applied. Export a version to compare with the saved document.');
          else if (recovery.hasChanges) manageRecovery('You already have unsaved edits open. Export an earlier version to compare, or reopen the page before restoring it.');
          else if (groupRecoveryCopies(entryCopies)[0]?.needsChoice) manageRecovery('These stored versions differ. Choose which work to restore. No version will be selected or merged automatically.');
          else void restore(candidate);
        }}>Restore changes</button>
        <button type="button" className="destructive" disabled={busy} onClick={() => entryCopies.length > 1 ? manageRecovery('Choose the specific version to discard. Other versions and the saved page will not change.') : discardRecovery(candidate)}>Discard</button>
      </div>
    </aside>}
  </>;

  if (viewer === undefined) return <><ApplicationHeader /><main className="editor-shell"><p>Checking sign-in…</p></main></>;
  if (viewer === null) return (<>
    <ApplicationHeader />
    <main className="editor-shell">
      <p>Sign in with the GitHub account you use to edit the website.</p>
      {error && <p className="message error" role="alert">{error}</p>}
      <a className="button primary" href={`${API}/api/auth/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`}>Sign in with GitHub</a>
    </main>
  </>);

  const account = <span className="application-account">Signed in as <strong>{viewer}</strong> · <button className="link-button" type="button" disabled={busy} onClick={logout}>Sign out</button></span>;

  if (!area || !config) return (<>
    <ApplicationHeader account={account} />
    <main className="editor-shell">
      {authenticationPanel}
      {storageWarning}
      <p className="dashboard-intro">Choose a content area to create a page or edit existing content.</p>
      <p>Saved drafts can be viewed and edited by other authorized editors.</p>
      {error && <p className="message error" role="alert">{error}</p>}
      <nav className="dashboard-grid" aria-label="Content areas">
        {Object.entries(CONTENT_AREAS).map(([name, item]) => <button className="dashboard-card" type="button" key={name} onClick={() => selectArea(name as AreaName)}>
          <span className="dashboard-card-title">{item.label}<span aria-hidden="true"> →</span></span>
        </button>)}
      </nav>
    </main>
  </>);

  const backToList = () => { if (area && navigation.navigate({ area })) window.scrollTo({ top: 0 }); };
  const backToDashboard = () => { if (selectArea(null)) window.scrollTo({ top: 0 }); };

  if (!project) return (<>
    <ApplicationHeader account={account} />
    <main className="editor-shell">
      <nav className="editor-navigation" aria-label="Editor navigation">
        <button className="back" type="button" disabled={busy} onClick={backToDashboard}>← Back to dashboard</button>
        <span className="navigation-location">{config.label}</span>
      </nav>
      {storageWarning}
      {error && <p className="message error" role="alert">{error}</p>}
      {authenticationPanel}
      {error && (route.filename || route.draftId) && <button type="button" disabled={busy || !!authIssue} onClick={() => { void activateRoute(route); }}>Retry opening entry</button>}
      <div className="list-heading"><h2>{config.label}</h2>{config.create && <button className="primary" type="button" disabled={busy} onClick={create}>New {config.itemLabel.toLowerCase()}</button>}</div>
      <p className="list-discovery-note">Choose a page to edit, or continue working on a saved draft. Changes won't appear on the public website until they're published.</p>
      {listRefreshing ? <p role="status">Refreshing content list… Showing the previous list while checking for changes.</p> : listStale && !route.filename && <p role="status">This list may be out of date. Open an entry to check its current editing state.</p>}
      {listWarnings.map((warning,index)=><p className="message" role="status" key={index}>{warning}</p>)}
      {route.filename ? busy && <p role="status">Checking document and saved work…</p> : busy ? <p role="status">Loading content…</p> : <ul className="project-list">{sortedProjects.map((item) => <li className={item.hasDraft || (item.draft && item.visibilityKnown) ? 'draft-entry' : ''} key={item.path}><button type="button" disabled={!!authIssue} onClick={() => open(item.name)}>
        <span className="content-name">{item.name.replace(/\.mdx?$/, '')}</span>
        {recovery.copies.some(copy => copy.route.area === area && copy.route.filename === item.name) && <span className="unsaved-indicator">Unsaved edits</span>}
        {(item.hasDraft || (item.draft && item.visibilityKnown === true)) && <span className="visibility-badge status-draft">Draft</span>}
        {item.discovery === 'provisional' && <>
          {!item.onMain && <span className="visibility-badge">New draft</span>}
          {(item.needsReview || item.draftHint === 'review') ? <span className="visibility-badge">Needs review</span> : item.unpublishedChanges && item.onMain ? <span className="visibility-badge">Unpublished changes</span> : null}
        </>}
        {(item.candidateHeads?.length || item.hasDraft || recentPublications.current.has(`/api/publish/${area}/${encodeContentPath(item.name)}`)) ? <LibraryPublicationProgress path={`/api/publish/${area}/${encodeContentPath(item.name)}`} load={loadListPublicationStatus} onDeployed={status => { void refreshDeployedList(area, `/api/publish/${area}/${encodeContentPath(item.name)}`, status); }} recent={recentPublications.current.has(`/api/publish/${area}/${encodeContentPath(item.name)}`)} /> : null}
      </button></li>)}</ul>}
    </main>
  </>);

  const livePage = publishedPageUrl(publicationInfo);
  const savedDate = project.lastSavedAt ? new Date(project.lastSavedAt) : null;
  const savedTime = savedDate && Number.isFinite(savedDate.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(savedDate) : null;
  const needsSave = dirty || !project.sha || !!project.creationAttempt || !!(project.resumeHead && project.preservedEdits);
  // A save while GitHub is merging would join the request, so pause saving until it merges.
  const publishingNow = publicationInfo?.state === 'pr-open' && publicationInfo.autoMerge === true && publicationInfo.checks !== 'failed';
  const discardBlocked = authIssue ? 'Check your sign-in before discarding the draft.' : publishingNow ? 'This page is being published. Cancel publishing in Publication details before discarding the draft.' : dirty ? 'Save or download your unsaved edits before discarding the saved draft.' : '';
  const discardDraft = async () => {
    if (!project.hasDraft || !project.head || busy || discardBlocked) return;
    if (!window.confirm(`Discard the saved draft of “${project.title.trim() || project.filename}”?\n\nThe page goes back to the version on the website${project.baselineExists ? '' : ' (this page has never been published, so it will be removed from the editor)'}. This can't be undone from the editor. Choose Cancel and Save backup file first if you might want these changes later.`)) return;
    setBusy(true); setError(''); setNotice('');
    let leave = false;
    try {
      const path = `/api/content/${area}/${encodeURIComponent(project.filename)}`;
      const result = await api<{ discarded: boolean; onWebsite: boolean }>(`${path}?head=${project.head}`, { method: 'DELETE' });
      if (!result.onWebsite) leave = true;
      else {
        const fresh = await api<Project>(path);
        setProject(fresh); setBaseline(fresh); setSavedSnapshot(JSON.stringify(fresh)); setBodyEditorSession(session => session + 1);
        setPublicationInfo(undefined); setNotice('Draft discarded. The editor now shows the version on the website.');
      }
    } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
    if (leave) backToList();
  };
  const saveStatus = <span className="working-copy-status">{!dirty && project.sha && <>{savedTime && <time dateTime={project.lastSavedAt}>{savedTime}</time>}{project.lastSavedBy && <> · {project.lastSavedBy}</>}</>}</span>;
  const resumePublication = publicationCanResume(publicationInfo) && publicationInfo?.action !== 'unpublish';
  const publicationBlocked = publicationBlocksNewRequest(publicationInfo) && !resumePublication;
  const alreadyPublished = publicationInfo && publicationApplied(publicationInfo) && !project.preservedEdits && !publicationInfo.newerDraft && publicationInfo.selectedHead === project.head;
  const primaryPublish = () => {
    if (resumePublication && publicationInfo) requestPublicationConfirmation('publish', publicationInfo.selectedHead, publicationInfo.state === 'pr-open' ? publicationInfo : undefined);
    else requestPublicationConfirmation('publish');
  };


  return (
    <DraftImages.Provider value={{ area, filename: project.sha ? project.filename : '', add: image => {
      // Accepted uploads belong to this open document, not the picker UI.
      // Closing a picker must not clear these assets; recovery retains them,
      // and Save draft sends them with the document for reference validation.
      const assets = [...(project.assets || []).filter(asset => asset.path !== image.path), image];
      setPendingImagePreviews(assets);
      setProject(current => current ? { ...current, assets } : current);
    } }}>
    <ApplicationHeader compact account={account} />
    <main className="editor-shell editor-workspace">
      {leavePrompt && <UnsavedChangesDialog message={leavePrompt.message} onKeepEditing={() => showLeavePrompt(null)} onLeave={leaveEditor} />}
      {publicationConfirmation && (publicationConfirmation.action === 'unpublish' ? <UnpublishDialog
        revision={{ filename: project.filename }}
        disabled={busy || dirty || !!authIssue || !autoMergeAvailable || publicationConfirmation.loaded !== JSON.stringify(project)}
        onCancel={() => setPublicationConfirmation(undefined)}
        onConfirm={confirmPublication} /> : <PublicationDialog action="publish"
        published={project.baselineExists !== false && (publicationInfo?.website?.publication === 'published' || (publicationInfo?.website?.publication !== 'unpublished' && publicationInfo?.mainDraft === false))}
        revision={{ filename: project.filename, head: publicationConfirmation.head, earlier: publicationConfirmation.head !== project.head, savedAt: publicationConfirmation.head === project.head ? project.lastSavedAt : undefined, savedBy: publicationConfirmation.head === project.head ? project.lastSavedBy : undefined }}
        disabled={busy || dirty || !!authIssue || !autoMergeAvailable || publicationConfirmation.loaded !== JSON.stringify(project)}
        onCancel={() => setPublicationConfirmation(undefined)}
        onConfirm={confirmPublication} />)}
      <nav className="editor-navigation" aria-label="Editor navigation">
        <button className="back" type="button" disabled={busy} onClick={backToList}>← Back to {config.label}</button>
        <div className="navigation-actions"><button className="top-save" aria-busy={saving || restoringChanges || undefined} data-unsaved={needsSave} title={publishingNow ? "Saving is paused while this page is being published." : needsSave ? "Save your changes as a draft." : "Draft saved."} type="button" disabled={busy || !!authIssue || !needsSave || publishingNow} onClick={() => save()}>{restoringChanges ? 'Restoring changes…' : saving ? 'Saving…' : project.creationAttempt ? 'Retry creation safely' : 'Save draft'}</button><button className="publish-document" type="button" disabled={busy || dirty || (!project.hasDraft && !resumePublication) || !!authIssue || publicationBlocked || !!alreadyPublished || !autoMergeAvailable} title={dirty ? 'Save your changes before publishing.' : !autoMergeAvailable ? 'Publishing is not enabled yet. Ask a maintainer.' : undefined} onClick={primaryPublish}>Publish</button><span className="publication-action-slot" ref={setPublicationActionTarget}>{!project.sha && <button className="unpublish-document" type="button" disabled>Unpublish</button>}</span></div>
      </nav>
      <div className="recovery-options-row"><RecoveryFileOptions
        key={`${recoveryScope}:${routeKey(route)}`}
        context={JSON.stringify([recoveryScope, routeKey(route), project])}
        route={route} disabled={busy}
        restoreBlocked={authIssue ? 'Check your sign-in before restoring a backup.' : recovery.hasChanges ? 'Save your current edits before restoring a backup. If saving is unavailable, download a backup of your current work and keep it before reopening the page.' : ''}
        onDownload={() => { const copy = recovery.currentCopy(); if (copy) downloadRecovery(copy); }}
        onRestore={async (copy, context) => {
          if (context !== JSON.stringify([recoveryScope, routeKey(route), project])) throw new Error('The open page changed. Choose the backup file again.');
          await restore(copy, true);
        }}
        onDiscardDraft={project.hasDraft && project.sha ? () => void discardDraft() : undefined}
        discardBlocked={discardBlocked}
      /></div>
      <h1>{project.title.trim() || 'Untitled page'}</h1>
      {!project.sha && <section className="publication-status"><div className="publication-summary"><div className="document-status-row"><strong className="publication-heading save-state draft-status visibility-badge status-draft">Unsaved changes</strong></div><p className="publication-notice">This page has not been published.</p></div></section>}
      {project.sha && <PublicationStatus filePath={`src/content/docs/${area}/${project.filename}`} onAutoMergeAvailable={setAutoMergeAvailable} onStatus={setPublicationInfo} technicalError={publicationIssue} technicalDetails={project.mainChanged ? <p>This page was changed outside the editor while you had a draft. Ask a maintainer to combine the changes.</p> : undefined} onAutoMerge={(status, enabled) => { if (enabled) requestPublicationConfirmation(status.action || 'publish', status.selectedHead, status); else void setAutomaticPublication(status, false); }} actionTarget={publicationActionTarget} saveStatus={saveStatus} key={`${area}/${project.filename}`} path={`/api/publish/${area}/${encodeContentPath(project.filename)}`} head={project.head} sha={project.sha} dirty={dirty} hasDraft={!!project.hasDraft} preservedEdits={!!project.preservedEdits} newPage={project.baselineExists === false} onUnpublish={() => requestPublicationConfirmation('unpublish')} refreshVersion={publicationVersion} disabled={busy || !!authIssue} load={loadPublicationStatus} submitted={submittedPR?.path === `/api/publish/${area}/${encodeContentPath(project.filename)}` ? submittedPR.status : undefined} onRetry={(head, action) => requestPublicationConfirmation(action || 'publish', head)} />}
      {project.mainChanged && <p className="message error">This saved version is based on an older website version. Saving is blocked to protect the current page. Keep or download your changes and ask a maintainer for help.</p>}
      {recoveryPanel}
      {notice && <p className="message success" role="status">{notice}</p>}
      {error && <p className="message error" role="alert">{error}</p>}
      {authenticationPanel}
      {isArticle && project.sha && <p>Saved URL: /{area}/{project.filename.replace(/\.mdx?$/, '').replace(/\/index$/, '')}/</p>}
      {!project.sha && project.creationAttempt && <p>Retry checks the original URL: /{area}/{project.creationAttempt.filename.replace(/\.mdx$/, '')}/. Changing the title keeps this URL.</p>}
      {suggestedFilename && !project.sha && <button type="button" disabled={busy} onClick={() => save(suggestedFilename)}>Create as {suggestedFilename.replace(/\.mdx$/, '')}</button>}
      <div className="document-toolbar" aria-label="Editor view">
        <div className="editor-mode-toggle segmented-control" role="group" aria-label="Editor view">
          <button type="button" aria-pressed={!previewMode} aria-controls="document-edit" disabled={busy} onClick={() => setPreviewMode(false)}>Edit</button>
          <button type="button" aria-pressed={previewMode} aria-controls="document-preview" disabled={busy} onClick={() => setPreviewMode(true)}>Preview</button>
        </div>
        {livePage && <a className="view-live-page" href={livePage} target="_blank" rel="noopener noreferrer">View published page <ExternalLinkIcon /></a>}
      </div>
      {previewMode && <DocumentPreview project={project} area={area} apiBase={API} />}
      <form id="document-edit" hidden={previewMode} inert={previewMode} onSubmit={(event) => event.preventDefault()}>
        <fieldset className="editor-fields" disabled={busy}>
        {!project.sha && !isArticle && <label>Filename <span>(generated from title)</span><input value={project.filename} onChange={(event) => setProject({ ...project, filename: slugify(event.target.value) })} placeholder="example-project" /></label>}
        <label><FieldLabel text="Title" required /><input required value={project.title} onChange={(event) => setProject({ ...project, title: event.target.value })} /></label>
        {(config.description || project.frontmatterFields?.includes('description')) && <label>Description<textarea rows={3} value={project.description} onChange={(event) => setProject({ ...project, description: event.target.value })} /></label>}
        <BlogMetadata project={project} onChange={setProject} blog={isArticle} fields={[...new Set([...config.metadataFields, ...(project.frontmatterFields || []).filter((field) => ['date', 'excerpt', 'authors', 'tags', 'cover'].includes(field))])]} />
        <PageMetadataControls area={area} project={project} onChange={setProject} />
        <label>Body</label>
        {isUpdate && <p className="update-help">Use headings, text, links, images, lists, and tables. Include only the sections you need; all headings and their order are editable.</p>}
        {isUpdate && showUpdateStarter && <section className="update-options" aria-label="Choose an update starting point">
          <p>Start with familiar monthly headings or write your own update.</p>
          <div className="actions"><button type="button" onClick={() => {
            setProject({ ...project, body: PROGRAM_UPDATE_OUTLINE }); setShowUpdateStarter(false); setBodyEditorSession((session) => session + 1);
          }}>Start with monthly outline</button><button type="button" onClick={() => setShowUpdateStarter(false)}>Start blank</button></div>
        </section>}
        {isUpdate && project.conversion && !project.convertProgramUpdate && <section className="update-options" aria-label="Existing update conversion">
          {project.conversion.error ? <p>{project.conversion.error} You can still edit metadata and the editable text below. Existing MDX stays preserved.</p> : <>
            <p>This update uses an older layout. Preview a single-column version to make its supported content editable. Unfamiliar components will stay read-only.</p>
            <button type="button" disabled={showConversionPreview} onClick={() => {
              if (project.body !== parseContent(project.content).body) return setError('Save your text changes before previewing a conversion so they are included.');
              setError(''); setShowConversionPreview(true);
            }}>Preview editable version</button>
          </>}
        </section>}
        {showConversionPreview && project.conversion?.body != null ? <section className="update-conversion-preview" aria-label="Conversion preview">
          <h2>Conversion preview</h2>
          <p>Cards become headings, search chips become lists, and chart layouts become a single column. Text, links, images, captions, and tables are retained. This preview has not changed the file.</p>
          <div className="actions"><button className="primary" type="button" onClick={() => {
            setProject({ ...project, body: project.conversion!.body!, convertProgramUpdate: true }); setShowConversionPreview(false); setBodyEditorSession((session) => session + 1);
          }}>Use editable version</button><button type="button" onClick={() => setShowConversionPreview(false)}>Cancel preview</button></div>
          <fieldset disabled className="conversion-preview-content cms-preview" aria-label="Read-only converted content">{splitBody(project.conversion.body).filter((segment) => segment.content.trim() && segment.protectedType !== 'setup').map((segment) => <ConversionPreviewBlock key={segment.id} segment={segment} />)}</fieldset>
        </section> : <>
          {project.convertProgramUpdate && <p className="message" role="status">The editable version is ready. Choose Save draft to keep this conversion.</p>}
          {!!project.protectedRemovals?.length && <details className="pending-removals">
            <summary>{project.protectedRemovals.length} original content block(s) marked for removal</summary>
            <p>Save draft to keep these changes. The removed source remains available here until saved.</p>
            {project.protectedRemovals.map((source, index) => <ProtectedSource key={index} segment={{ ...splitBody(source)[0], content: source }} />)}
          </details>}
          <div inert={busy}><BodyEditor key={bodyEditorSession} initialValue={project.body} format={project.filename.endsWith('.md') ? 'md' : 'mdx'} onChange={(body, removal) => { setShowUpdateStarter(false); setProject((current) => {
            if (!current) return current;
            const protectedRemovals = [...(current.protectedRemovals || [])];
            if (removal?.undo) { const index = protectedRemovals.lastIndexOf(removal.source); if (index >= 0) protectedRemovals.splice(index, 1); }
            else if (removal) protectedRemovals.push(removal.source);
            return { ...current, body, protectedRemovals: protectedRemovals.length ? protectedRemovals : undefined };
          }); }} /></div>
        </>}
        <div className="actions editor-actions"><button className="back" disabled={busy} type="button" onClick={backToList}>← Back to {config.label}</button></div>
        </fieldset>
      </form>
    </main>
    </DraftImages.Provider>
  );
}
