import { contentArea, contentDirectory, validateContentPath } from './contentAreas.mjs';
const failure = (status, message) => Object.assign(new Error(message), { status });

export async function digest(value) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', typeof value === 'string' ? new TextEncoder().encode(value) : value))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
export function documentPath(area, filename) {
  const canonical = validateContentPath(filename);
  // Decode once at the HTTP boundary; aliases must not create another identity.
  if (canonical !== filename || canonical.split('/').at(-1).startsWith('_')) throw failure(400, 'Use a canonical, routed document filename.');
  return `${contentDirectory(area)}/${canonical}`;
}

// Each page has at most one working branch, named after the page itself:
// cms/drafts/<area>/<filename>. Publishing opens a PR from it; GitHub deletes
// the branch after the merge, so the next edit starts fresh from main.
export const DRAFT_PREFIX = 'cms/drafts/';
export function draftBranch(area, filename) {
  documentPath(area, filename);
  if (filename.split('/').some(part => part.startsWith('.'))) throw failure(400, 'Use a document filename without hidden folders.');
  return `${DRAFT_PREFIX}${area}/${filename}`;
}
// The page a working branch belongs to, or null for branches the CMS doesn't
// manage (including drafts saved by older CMS versions).
export function draftDocument(branch) {
  if (typeof branch !== 'string' || !branch.startsWith(DRAFT_PREFIX)) return null;
  const [area, ...parts] = branch.slice(DRAFT_PREFIX.length).split('/'), filename = parts.join('/');
  try {
    if (!contentArea(area) || draftBranch(area, filename) !== branch) return null;
    return { area, filename, path: documentPath(area, filename) };
  } catch { return null; }
}
