import { websiteStatus, pendingDeployment } from './websiteStatus.mjs';
import { requireUnpublishCapability, CAPABILITY_PATH } from './unpublishGate.mjs';
import { digest, documentPath, draftBranch, draftDocument, DRAFT_PREFIX } from './draftIdentity.mjs';
export { documentPath, draftBranch } from './draftIdentity.mjs';
import { contentDirectory } from './contentAreas.mjs';
import { documentRoute, documentSlug, routeConflictMessage } from './contentRoutes.mjs';
import { snapshotRoutes, availablePostFilename } from './blogStorage.mjs';
import { contentVisibility, withContentVisibility } from './content.mjs';
import { postSlug } from './blog.mjs';
import { validateCreationAttempt, uncertainCreation } from './articleCreation.mjs';
import { validateImageUpload, validateImagePath, IMAGE_DIRECTORY } from './imageAssets.mjs';
import { imageReferences } from './publicationCandidate.mjs';
import { createPublicationClient, PUBLICATION_COMMIT } from './publicationPR.mjs';
import { discoverContent } from './contentDiscovery.mjs';

// Drafts: each page has one working branch, cms/drafts/<area>/<filename>
// (see draftIdentity.mjs). Save Draft commits there; Publish opens a PR from it.
const SHA = /^[a-f0-9]{40}$/;
// Asks GitHub for a blob's raw bytes. Request helpers return a Uint8Array for it
// instead of JSON, so images are never base64-decoded in JavaScript (the hosted
// API has a small CPU budget per request).
export const RAW_BLOB = 'application/vnd.github.raw+json';
const CREATION_MARKER = 'CMS-Creation: ';
const write = (data, method = 'POST') => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const failure = (status, message) => Object.assign(new Error(message), { status });
export const draftConflict = () => failure(409, 'Someone saved a newer version of this page since you opened it. Your unsaved edits are still here; download a backup before reopening the page.');
const mainChangedError = () => failure(409, 'This page was also changed on the website since your draft began, so the draft can no longer be saved or published safely. Open Recovery options, choose Save backup file, then Discard saved draft. Reopen the page and restore your backup.');
export function decodeBytes(value) {
  try { return Uint8Array.from(atob(value.replace(/\s/g, '')), char => char.charCodeAt(0)); }
  catch { throw failure(400, 'Image or blob content is not valid base64.'); }
}
export function encodeBytes(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export async function prepareDraftImage({ area, documentFilename, filename, mimeType, bytes }) {
  const path = documentPath(area, documentFilename);
  const safe = validateImageUpload({ filename, mimeType, bytes });
  const name = safe.replace(/\.[^.]+$/, '');
  return { path: `cms-${(await digest(path)).slice(0, 32)}/${name}-${await digest(bytes)}.${safe.split('.').at(-1)}`, mimeType, content: encodeBytes(bytes), filename: safe };
}
export async function gitBlobShaBytes(bytes) {
  const header = new TextEncoder().encode(`blob ${bytes.length}\0`), value = new Uint8Array(header.length + bytes.length);
  value.set(header); value.set(bytes, header.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', value))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

// Shared by the local gateway and Cloudflare.
export function createDraftStore({ request, owner = 'geobtaa', repo = 'geobtaa.github.io', fetchPublic = fetch }) {
  const commits = new Map(), trees = new Map(), blobs = new Map();
  const cached = (cache, key, read) => {
    if (!cache.has(key)) cache.set(key, Promise.resolve().then(read).catch(error => { cache.delete(key); throw error; }));
    return cache.get(key);
  };
  const graphql = async (query, variables = {}) => {
    const result = await request('/graphql', write({ query, variables: { owner, repo, ...variables } }));
    if (result.errors?.length || !result.data?.repository) throw failure(503, 'GitHub could not be read. Nothing was changed; try again.');
    return result.data.repository;
  };
  const refPath = name => name.split('/').map(encodeURIComponent).join('/');
  const ref = async name => {
    try { const result = await request(`/git/ref/${refPath(name)}`); if (!SHA.test(result.object?.sha || '')) throw failure(503, 'Unreadable repository reference.'); return result.object.sha; }
    catch (error) { if (error.status === 404) return null; throw error; }
  };
  const commit = sha => cached(commits, sha, () => request(`/git/commits/${sha}`));
  const treeAt = async head => {
    const sha = (await commit(head)).tree.sha;
    return cached(trees, sha, async () => {
      const result = await request(`/git/trees/${sha}?recursive=1`);
      if (result.truncated !== false || !Array.isArray(result.tree)) throw failure(503, 'The repository tree is incomplete. Nothing was saved.');
      return new Map(result.tree.filter(item => item.type !== 'tree').map(item => [item.path, item]));
    });
  };
  const blob = sha => cached(blobs, sha, async () => {
    const result = await request(`/git/blobs/${sha}`);
    if (result.encoding !== 'base64' || typeof result.content !== 'string') throw failure(503, 'The repository blob could not be read.');
    return decodeBytes(result.content);
  });
  const text = async item => {
    if (!item || item.type !== 'blob' || item.mode !== '100644') throw failure(409, 'The document must be a regular repository file.');
    return new TextDecoder('utf-8', { fatal: true }).decode(await blob(item.sha));
  };
  // One file at one commit, without reading the whole tree.
  const fileObject = async (head, path) => {
    const data = await graphql(`query CMSFile($owner:String!,$repo:String!,$expression:String!){repository(owner:$owner,name:$repo){object(expression:$expression){...on Blob{oid text isTruncated}}}}`, { expression: `${head}:${path}` });
    const value = data.object;
    if (!value) return null;
    if (!SHA.test(value.oid || '') || value.isTruncated !== false || typeof value.text !== 'string') throw failure(503, 'The document could not be read.');
    return value;
  };
  const fileText = async (head, path) => (await fileObject(head, path))?.text ?? null;
  const blobAt = async (head, path) => (await fileObject(head, path))?.oid ?? null;
  async function preloadText(items) {
    const missing = [...new Set(items.filter(item => item && !blobs.has(item.sha)).map(item => item.sha))];
    for (let start = 0; start < missing.length; start += 32) {
      const batch = missing.slice(start, start + 32);
      const data = await graphql(`query CMSDraftText($owner:String!,$repo:String!){repository(owner:$owner,name:$repo){${batch.map((sha, index) => `b${index}: object(oid: ${JSON.stringify(sha)}){...on Blob{oid text isTruncated}}`).join(' ')}}}`);
      for (const [index, sha] of batch.entries()) {
        const value = data[`b${index}`];
        if (value?.oid === sha && value.isTruncated === false && typeof value.text === 'string') blobs.set(sha, Promise.resolve(new TextEncoder().encode(value.text)));
      }
    }
  }
  const main = async () => { const head = await ref('heads/main'); if (!head) throw failure(503, 'The main content baseline is unavailable.'); return { head, files: await treeAt(head) }; };
  async function authorize() {
    const repository = await request('');
    if (!repository.permissions?.push) throw Object.assign(failure(403, 'Repository write permission could not be verified. Sign in again with an authorized account.'), { code: 'access_denied' });
  }
  // All working branches the CMS manages.
  async function drafts() {
    const output = [];
    for (let page = 1; page <= 20; page++) {
      const refs = await request(`/git/matching-refs/heads/${DRAFT_PREFIX}?per_page=100&page=${page}`);
      if (!Array.isArray(refs)) throw failure(503, 'Saved drafts could not be listed.');
      for (const item of refs) {
        const document = draftDocument(item.ref?.slice('refs/heads/'.length));
        if (document && SHA.test(item.object?.sha || '')) output.push({ ...document, branch: item.ref.slice('refs/heads/'.length), head: item.object.sha });
      }
      if (refs.length < 100) break;
    }
    return output;
  }
  // Did someone change the page on main after this draft started?
  async function mainChanged(head, mainHead, path) {
    const comparison = await request(`/compare/${mainHead}...${head}?per_page=1`);
    const base = comparison.merge_base_commit?.sha;
    if (!SHA.test(base || '')) throw failure(503, 'The draft could not be compared with the website version.');
    if (base === mainHead) return false;
    const [before, now] = await Promise.all([blobAt(base, path), blobAt(mainHead, path)]);
    return before !== now;
  }
  const publication = createPublicationClient({ request, owner, repo, ref, commit, fileText, blobAt, authorize, mainChanged, branchFor: draftBranch, documentPath, getContent: (area, filename) => getContent(area, filename) });
  // The page's working branch, ignoring one whose content was already merged
  // (normally GitHub deletes those branches automatically).
  async function active(area, filename) {
    const branch = draftBranch(area, filename), head = await ref(`heads/${branch}`);
    if (!head) return null;
    const pr = await publication.latestPR(branch);
    return { branch, head, spent: pr?.state === 'merged' && pr.head === head, pr };
  }
  async function record(draft, path, baseline) {
    const files = await treeAt(draft.head), item = files.get(path);
    if (!item) throw failure(409, 'The saved draft does not contain this document. Ask a maintainer to check its branch.');
    const value = await commit(draft.head);
    return { filename: path.split('/').slice(4).join('/'), sha: item.sha, content: await text(item), branch: draft.branch, head: draft.head, hasDraft: true, baselineExists: baseline.files.has(path), mainChanged: await mainChanged(draft.head, baseline.head, path), lastSavedBy: value.author?.name, lastSavedAt: value.author?.date };
  }
  async function getContent(area, filename) {
    const path = documentPath(area, filename), [baseline, draft] = await Promise.all([main(), active(area, filename)]);
    if (draft && !draft.spent) return { ...await record(draft, path, baseline), filename };
    const file = baseline.files.get(path);
    if (!file) throw failure(404, 'This document is not on the website or in a saved draft.');
    // Just published unchanged: tell the editor which saved revision this was,
    // so an open editor and its browser backup keep working after the merge.
    const pr = draft ? draft.pr : await publication.latestPR(draftBranch(area, filename));
    let resume = {};
    if (pr?.state === 'merged' && await blobAt(pr.head, path) === file.sha) {
      const resumeHead = await publication.savedRevision(pr);
      resume = { resumeHead, resumeSourceSha: await blobAt(resumeHead, path) };
    }
    return { filename, sha: file.sha, content: await text(file), branch: 'main', head: baseline.head, hasDraft: false, baselineExists: true, ...resume };
  }
  // The editor's copy was published unchanged (draft branch merged and removed).
  async function publishedUnchanged(branch, expectedHead, path, mainBlob) {
    if (!SHA.test(expectedHead || '')) return false;
    const pr = await publication.latestPR(branch);
    if (pr?.state !== 'merged') return false;
    const top = await commit(pr.head);
    const saved = pr.head === expectedHead || PUBLICATION_COMMIT.test(top.message || '') && top.parents?.[0]?.sha === expectedHead;
    return saved && await blobAt(pr.head, path) === mainBlob;
  }

  // The commit that created a page in a given attempt (for retrying a lost response).
  async function creationCommit(head, creationId) {
    for (let sha = head, steps = 0; SHA.test(sha || '') && steps < 100; steps++) {
      const value = await commit(sha);
      if (value.message?.includes(CREATION_MARKER + creationId)) return sha;
      if (!/^\[CF-Pages-Skip\] /.test(value.message || '')) return null; // Reached main.
      sha = value.parents?.[0]?.sha;
    }
    return null;
  }
  async function saveContent({ area, filename, content, sha, head: expectedHead, assets = [], creationId }) {
    const path = documentPath(area, filename);
    await authorize();
    const [baseline, draft] = await Promise.all([main(), active(area, filename)]);
    const branch = draftBranch(area, filename), live = draft && !draft.spent ? draft : null;
    const saved = async head => ({ ...await record({ branch, head }, path, baseline), filename, commitSha: head, resumeHead: null });
    let parent, files;
    if (live) {
      if (creationId && !sha) {
        const original = await creationCommit(live.head, creationId);
        if (original) return { ...await saved(original), replayed: true };
        throw Object.assign(draftConflict(), { creationState: 'not-created' });
      }
      if (expectedHead !== live.head) {
        // Allow saving on top of the small commit Publish adds to the branch.
        const top = await commit(live.head);
        if (!PUBLICATION_COMMIT.test(top.message || '') || top.parents?.[0]?.sha !== expectedHead || await blobAt(expectedHead, path) !== sha) throw draftConflict();
      } else if ((await treeAt(live.head)).get(path)?.sha !== sha) throw draftConflict();
      if (await mainChanged(live.head, baseline.head, path)) throw mainChangedError();
      parent = live.head; files = await treeAt(live.head);
    } else {
      const mainBlob = baseline.files.get(path)?.sha || null;
      if (sha && !SHA.test(expectedHead || '')) throw draftConflict();
      if (sha ? mainBlob !== sha && !await publishedUnchanged(branch, expectedHead, path, mainBlob) : mainBlob) throw draftConflict();
      parent = baseline.head; files = baseline.files;
    }

    const original = files.has(path) ? await text(files.get(path)) : null;
    if (original !== null && (contentVisibility(original).draft !== contentVisibility(content).draft || documentSlug(original) !== documentSlug(content))) throw failure(400, 'Save Draft cannot change publication metadata or the page URL.');
    if (original === null) {
      if (contentVisibility(content).draft !== true) throw failure(400, 'New documents must be saved as drafts.');
      const claims = await snapshotRoutes([...baseline.files.values()], request, owner, repo);
      for (const other of await drafts()) if (other.path !== path) claims.set(documentRoute(`${other.area}/${other.filename}`), other.path);
      const route = documentRoute(`${area}/${filename}`, documentSlug(content));
      if (claims.has(route) && claims.get(route) !== path) throw Object.assign(failure(409, routeConflictMessage(route, claims.get(route))), { creationState: 'not-created' });
    }

    const entries = [{ path, mode: '100644', type: 'blob', content }];
    if (!Array.isArray(assets) || assets.length > 20) throw failure(400, 'Save at most 20 pending images at a time.');
    if (assets.reduce((sum, asset) => sum + (typeof asset?.content === 'string' ? asset.content.length : 0), 0) > 20_000_000) throw failure(413, 'Pending images exceed the 15 MB save limit. Save fewer images at a time.');
    const references = imageReferences(content, filename), uploaded = new Set();
    for (const asset of assets) {
      if (!asset || !['filename', 'mimeType', 'content'].every(key => typeof asset[key] === 'string')) throw failure(400, 'Invalid pending image upload.');
      const bytes = decodeBytes(asset.content);
      const prepared = await prepareDraftImage({ area, documentFilename: filename, filename: asset.filename, mimeType: asset.mimeType, bytes });
      if (!references.has(prepared.path)) continue; // Unused pending uploads never enter Git.
      const assetPath = `${IMAGE_DIRECTORY}/${prepared.path}`, existing = files.get(assetPath), blobSha = await gitBlobShaBytes(bytes);
      if (existing && existing.sha !== blobSha) throw failure(409, 'An image with this name already has different content.');
      if (!existing) {
        const created = await request('/git/blobs', write({ content: prepared.content, encoding: 'base64' }));
        if (created.sha !== blobSha) throw failure(503, 'GitHub did not confirm the uploaded image.');
        entries.push({ path: assetPath, mode: '100644', type: 'blob', sha: blobSha });
      }
      uploaded.add(prepared.path);
    }
    for (const image of references) if (image.startsWith('cms-') && !files.has(`${IMAGE_DIRECTORY}/${image}`) && !uploaded.has(image)) throw failure(400, 'An image is not saved with this document. Reattach its pending upload before saving.');

    const tree = await request('/git/trees', write({ base_tree: (await commit(parent)).tree.sha, tree: entries }));
    if (!tree.sha) throw failure(503, 'GitHub did not confirm the draft. Nothing was saved; try again.');
    const next = await request('/git/commits', write({ message: `[CF-Pages-Skip] Save draft: ${filename}${creationId ? `\n\n${CREATION_MARKER}${creationId}` : ''}`, tree: tree.sha, parents: [parent] }));
    if (!SHA.test(next.sha || '')) throw failure(503, 'GitHub did not confirm the draft. Nothing was saved; try again.');
    try {
      // force:false only succeeds if nobody else saved in the meantime.
      if (live) await request(`/git/refs/heads/${refPath(branch)}`, write({ sha: next.sha, force: false }, 'PATCH'));
      else if (draft?.spent) await request(`/git/refs/heads/${refPath(branch)}`, write({ sha: next.sha, force: true }, 'PATCH'));
      else await request('/git/refs', write({ ref: `refs/heads/${branch}`, sha: next.sha }));
    } catch (error) {
      const actual = await ref(`heads/${branch}`).catch(() => null);
      if (actual === next.sha) return saved(next.sha);
      const original = creationId && actual ? await creationCommit(actual, creationId) : null;
      if (original) return { ...await saved(original), replayed: true };
      if (creationId && ![403, 409, 422].includes(error.status)) throw uncertainCreation();
      if ([409, 422].includes(error.status)) throw draftConflict();
      throw error;
    }
    return saved(next.sha);
  }

  // Delete the page's working branch, returning the page to its website version.
  async function discardDraft({ area, filename, head }) {
    const path = documentPath(area, filename), branch = draftBranch(area, filename);
    if (!SHA.test(head || '')) throw failure(400, 'Reopen the page before discarding its draft.');
    await authorize();
    const current = await ref(`heads/${branch}`);
    if (current && current !== head) {
      const top = await commit(current);
      if (!PUBLICATION_COMMIT.test(top.message || '') || top.parents?.[0]?.sha !== head) throw failure(409, 'Someone saved this draft since you opened it. Reopen the page before discarding it.');
    }
    if (current) {
      const pr = await publication.latestPR(branch);
      if (pr?.state === 'open' && pr.autoMerge) throw failure(409, 'This page is being published. Cancel publishing in Publication details before discarding the draft.');
      // GitHub closes any open publication request for the branch.
      await request(`/git/refs/heads/${refPath(branch)}`, { method: 'DELETE' });
    }
    return { discarded: !!current, onWebsite: await blobAt(await ref('heads/main'), path) !== null };
  }
  async function readMainFile(path) {
    return fileText(await ref('heads/main'), path);
  }
  async function assertUnpublishEnabled(enabled) {
    return requireUnpublishCapability({ enabled, readMainCapability: async () => {
      const content = await readMainFile(CAPABILITY_PATH);
      return content ? JSON.parse(content) : null;
    } });
  }
  async function getWebsiteInfo(area, filename, { unpublishEnabled, publicationRequest = null } = {}) {
    const path = documentPath(area, filename);
    const website = owner === 'geobtaa' && repo === 'geobtaa.github.io' ? await websiteStatus({ request, path, fetchPublic, publicationRequest, includeHistory: true }) : { publication: 'unavailable' };
    let mainDraft = null, enabled = false;
    try {
      const content = await readMainFile(path);
      if (content) mainDraft = contentVisibility(content).draft;
      if (unpublishEnabled === 'true') { await assertUnpublishEnabled(unpublishEnabled); enabled = true; }
    } catch { /* Unknown main or capabilities cannot enable writes. */ }
    const deployment = publicationRequest?.state === 'merged' && !website.requestApplied ? await pendingDeployment({ request, mergeHead: publicationRequest.mergeHead }) : null;
    return { website, mainDraft, unpublishEnabled: enabled, ...(deployment ? { deployment } : {}) };
  }
  async function listContent(area) {
    const prefix = `${contentDirectory(area)}/`, baseline = await main();
    const entries = new Map([...baseline.files].filter(([path]) => path.startsWith(prefix) && /\.mdx?$/.test(path) && !path.split('/').at(-1).startsWith('_')).map(([path, file]) => [path, { name: path.slice(prefix.length), path, sha: file.sha, baselineExists: true, hasDraft: false }]));
    for (const draft of (await drafts()).filter(item => item.area === area)) {
      const content = await fileText(draft.head, draft.path);
      if (content !== null) entries.set(draft.path, { name: draft.filename, path: draft.path, filename: draft.filename, branch: draft.branch, head: draft.head, content, hasDraft: true, baselineExists: baseline.files.has(draft.path) });
    }
    await preloadText([...entries.values()].filter(item => item.content === undefined).map(item => baseline.files.get(item.path)));
    const visible = await withContentVisibility([...entries.values()], async item => item.content ?? text(baseline.files.get(item.path)));
    return { branch: 'main', entries: visible.map(({ content, ...item }) => item) };
  }

  return {
    assertUnpublishEnabled, getWebsiteInfo,
    preparePublication: publication.preparePublication,
    publishContent: publication.publishContent,
    setPublicationAutoMerge: publication.setPublicationAutoMerge,
    getPublicationStatus: publication.getPublicationStatus,
    initializeUnpublish: publication.initializeUnpublish,
    discardDraft,
    drafts: true, workspace: `${owner}/${repo}#cms-drafts-v1`, getContent, saveContent, listContent,
    discoverContent: area => discoverContent({ request, owner, repo }, area),
    async createBlog(input) {
      const area = input.area || 'posts';
      validateCreationAttempt(input.creationId, input.creationFilename);
      const filename = input.creationFilename || input.suggestedFilename || `${postSlug(input.title)}.mdx`;
      try {
        if (filename === 'index.mdx') throw failure(409, 'Choose an article filename other than index.');
        return await saveContent({ area, filename, content: input.content, assets: input.assets, creationId: input.creationId });
      } catch (error) {
        if (error.status === 409 && !input.creationRetry) {
          const list = await listContent(area);
          const suggestedFilename = availablePostFilename(input.title, [...list.entries.map(item => item.name), filename]);
          throw Object.assign(error, { suggestedFilename, creationState: 'not-created' });
        }
        throw error;
      }
    },
    async listImages({ area, filename } = {}) {
      let head = await ref('heads/main');
      if (area && filename) { const draft = await active(area, filename); if (draft && !draft.spent) head = draft.head; }
      const files = await treeAt(head);
      return { images: [...files].filter(([path]) => path.startsWith(`${IMAGE_DIRECTORY}/`) && /\.(png|jpe?g|gif|webp)$/i.test(path)).map(([path, file]) => ({ path, name: path.slice(IMAGE_DIRECTORY.length + 1), sha: file.sha })) };
    },
    async getImage(path) {
      path = validateImagePath(path);
      const full = `${IMAGE_DIRECTORY}/${path}`;
      let item = (await main()).files.get(full);
      // Not yet published: look in the working drafts.
      if (!item) for (const draft of await drafts()) { item = (await treeAt(draft.head)).get(full); if (item) break; }
      if (!item) throw failure(404, 'Image not found on the website or in a saved draft.');
      const bytes = await request(`/git/blobs/${item.sha}`, { headers: { Accept: RAW_BLOB } }); return { bytes, content: bytes };
    },
    uploadImage: prepareDraftImage,
  };
}
