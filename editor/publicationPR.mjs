import { sidebarBlockers } from './publicationRoutes.mjs';
import { documentRoute, documentSlug } from './contentRoutes.mjs';
import { publicationAction, publicationContent } from './publicationAction.mjs';
import { parseContent, contentVisibility } from './content.mjs';
import { verifyPublicationPolicy } from './publicationPolicy.mjs';

// Publishing = a pull request from the page's working branch into main, merged
// by GitHub auto-merge once the required check passes. The PR is the only
// publication record; no extra branches, tags or state are kept.
const SHA = /^[a-f0-9]{40}$/;
const fail = (status, message) => Object.assign(new Error(message), { status });
const write = (data, method = 'POST') => ({ method, body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
export const PUBLICATION_COMMIT = /^\[CF-Pages-Skip\] (Publish|Unpublish): /;
const PR_FIELDS = 'number id url state title mergedAt headRefOid headRepository{nameWithOwner} mergeCommit{oid} mergeable mergeStateStatus reviewDecision autoMergeRequest{enabledAt mergeMethod} commits(last:1){nodes{commit{statusCheckRollup{state}}}}';

export function publicationTitle(content, filename, action) {
  let title;
  try { title = parseContent(content).title.replace(/\s+/g, ' ').trim(); } catch { /* The build check validates content. */ }
  return `[CF-Pages-Skip] ${action === 'unpublish' ? 'Unpublish' : 'Publish'}: ${title || filename}`;
}

export function createPublicationClient({ request, owner, repo, ref, commit, fileText, blobAt, authorize, mainChanged, branchFor, documentPath, getContent }) {
  async function latestPR(branch) {
    const result = await request('/graphql', write({ query: `query CMSPublicationPR($owner:String!,$repo:String!,$head:String!){repository(owner:$owner,name:$repo){pullRequests(headRefName:$head,baseRefName:"main",first:10,orderBy:{field:CREATED_AT,direction:DESC}){nodes{${PR_FIELDS}}}}}`, variables: { owner, repo, head: branch } }));
    const nodes = result.data?.repository?.pullRequests?.nodes;
    if (result.errors?.length || !Array.isArray(nodes)) throw fail(503, 'GitHub publication status is unavailable. Your saved work is safe.');
    const node = nodes.find(item => item?.headRepository?.nameWithOwner === `${owner}/${repo}`);
    if (!node) return null;
    const checks = node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
    return {
      number: node.number, id: node.id, url: node.url, title: node.title, head: node.headRefOid,
      state: node.state === 'OPEN' ? 'open' : node.mergedAt ? 'merged' : 'closed',
      mergeHead: node.mergeCommit?.oid, conflict: node.mergeable === 'CONFLICTING',
      mergeState: node.mergeStateStatus, reviewDecision: node.reviewDecision, checksState: checks,
      checksFailed: ['ERROR', 'FAILURE'].includes(checks), autoMerge: !!node.autoMergeRequest,
      action: /^(?:\[CF-Pages-Skip\] )?Unpublish:/.test(node.title || '') ? 'unpublish' : 'publish',
    };
  }
  // The saved revision the editor published: the PR head, or its parent when
  // the head is the small commit that set the page's draft flag.
  async function savedRevision(pr) {
    const top = await commit(pr.head);
    return PUBLICATION_COMMIT.test(top.message || '') && SHA.test(top.parents?.[0]?.sha || '') ? top.parents[0].sha : pr.head;
  }
  async function status(pr, branchHead, selectedHead) {
    const state = pr.state === 'merged' ? 'merged' : pr.state === 'closed' ? 'closed' : pr.conflict ? 'conflict' : 'pr-open';
    const message = state === 'merged' ? 'Merged. GitHub Pages is deploying the website.'
      : state === 'closed' ? 'The publication request was closed without merging. Choose Publish to try again.'
      : state === 'conflict' ? 'This page was also changed on the website. Download a backup of your edits and ask a maintainer.'
      : 'Waiting for the build check. GitHub merges the request automatically when it passes.';
    return {
      state, number: pr.number, url: pr.url, message,
      selectedHead: selectedHead || await savedRevision(pr), snapshotHead: pr.head,
      ...(pr.mergeHead ? { mergeHead: pr.mergeHead } : {}),
      autoMerge: pr.autoMerge, mergeState: pr.mergeState, reviewDecision: pr.reviewDecision, checksState: pr.checksState,
      ...(pr.checksFailed ? { checks: 'failed' } : {}),
      ...(pr.action === 'unpublish' ? { action: 'unpublish' } : {}),
      newerDraft: !!branchHead && branchHead !== pr.head,
    };
  }
  async function unpublishBlockers(mainHead, area, filename, original) {
    const navigation = await fileText(mainHead, 'navigation.groups.json');
    if (navigation === null) throw fail(409, 'Navigation configuration is unavailable. Ask a maintainer.');
    const blockers = sidebarBlockers(JSON.parse(navigation), documentRoute(`${area}/${filename}`, documentSlug(original)));
    if (blockers.length) throw fail(409, `Cannot unpublish: explicit navigation entry ${blockers.join(', ')}. Ask a maintainer to update navigation.`);
  }
  // The branch head for the saved revision the editor has open. Publish may
  // already have added its draft-flag commit on top of that revision.
  const savedHead = async (branch, head) => {
    if (!SHA.test(head || '')) throw fail(400, 'Save the page before publishing.');
    const current = await ref(`heads/${branch}`);
    if (current === head) return current;
    if (current) {
      const top = await commit(current);
      if (PUBLICATION_COMMIT.test(top.message || '') && top.parents?.[0]?.sha === head) return current;
    }
    throw fail(409, 'The saved draft changed since you opened it. Reopen the page before publishing.');
  };

  return {
    latestPR, savedRevision,
    // Returns the saved content so the editor can show what will be published.
    async preparePublication({ area, filename, head, action = 'publish' }) {
      publicationAction(action);
      const path = documentPath(area, filename), branch = branchFor(area, filename);
      const current = await savedHead(branch, head);
      const content = await fileText(action === 'unpublish' ? await ref('heads/main') : current, path);
      if (content === null) throw fail(409, 'The document is unavailable.');
      return { head, content, assets: {}, ...(action === 'unpublish' ? { action } : {}) };
    },
    async publishContent({ area, filename, head, action = 'publish' }) {
      publicationAction(action);
      await authorize();
      await verifyPublicationPolicy(request);
      const path = documentPath(area, filename), branch = branchFor(area, filename);
      const current = await savedHead(branch, head);
      const mainHead = await ref('heads/main');
      if (await mainChanged(current, mainHead, path)) throw fail(409, 'This page was also changed on the website since the draft began. Download a backup of your edits and ask a maintainer.');
      const [saved, original] = await Promise.all([fileText(current, path), fileText(mainHead, path)]);
      if (saved === null) throw fail(409, 'The saved draft does not contain this document.');
      if (action === 'unpublish' && saved !== original && saved !== publicationContent({ action, original })) throw fail(409, 'This page has saved draft edits. Publish them first, or ask a maintainer to discard them. Nothing was changed.');
      const content = publicationContent({ action, saved, original });
      if (!parseContent(content).title?.trim()) throw fail(400, 'A publication requires a title.');
      if (original !== null && documentSlug(content) !== documentSlug(original)) throw fail(409, 'Publication cannot change the page URL.');
      if (action === 'unpublish') await unpublishBlockers(mainHead, area, filename, original);
      const title = publicationTitle(content, filename, action);
      let prHead = current;
      if (content !== saved) {
        const tree = await request('/git/trees', write({ base_tree: (await commit(current)).tree.sha, tree: [{ path, mode: '100644', type: 'blob', content }] }));
        const next = await request('/git/commits', write({ message: title, tree: tree.sha, parents: [current] }));
        if (!SHA.test(next.sha || '')) throw fail(503, 'GitHub did not confirm the publication commit. Your draft is safe; try again.');
        try { await request(`/git/refs/heads/${branch}`, write({ sha: next.sha, force: false }, 'PATCH')); }
        catch { if (await ref(`heads/${branch}`) !== next.sha) throw fail(409, 'The saved draft changed while publishing. Reopen the page and try again.'); }
        prHead = next.sha;
      }
      let pr = await latestPR(branch);
      if (pr?.state !== 'open') {
        const link = `https://github.com/${owner}/${repo}/blob/main/${path.split('/').map(encodeURIComponent).join('/')}`;
        const body = `${action === 'unpublish' ? 'Removes this page from the website' : 'Publishes saved changes to this page'} through the CMS.\n\nPage: [${area}/${filename}](${link})`;
        try { await request('/pulls', write({ title, head: branch, base: 'main', body })); }
        catch (error) { if ((await latestPR(branch))?.state !== 'open') throw error; }
        pr = await latestPR(branch);
        if (pr?.state !== 'open') throw fail(503, 'The publication request could not be confirmed. Your draft is safe; check status and try again.');
      } else if (pr.title !== title) {
        await request(`/pulls/${pr.number}`, write({ title }, 'PATCH')).catch(() => {});
      }
      return status({ ...pr, head: prHead, action }, prHead, head);
    },
    // Turn GitHub auto-merge on (or off) for the open publication request.
    async setPublicationAutoMerge({ area, filename, snapshotHead, enabled }) {
      if (typeof enabled !== 'boolean' || !SHA.test(snapshotHead || '')) throw fail(400, 'Check the request status before authorizing or cancelling publication.');
      await authorize();
      const branch = branchFor(area, filename);
      let pr = await latestPR(branch);
      if (!pr) throw fail(409, 'Create the publication request before authorizing it.');
      if (pr.head !== snapshotHead) throw fail(409, 'This publication request changed. Check its status before continuing.');
      const done = async () => status(pr, await ref(`heads/${branch}`));
      if (pr.state === 'merged') return done(); // Cancellation cannot undo a merge.
      if (pr.state === 'closed') throw fail(409, 'This publication request was closed. Choose Publish to try again.');
      if (enabled) await verifyPublicationPolicy(request);
      if (pr.autoMerge === enabled) return done();
      const mutate = async (name, type, input) => {
        const result = await request('/graphql', write({ query: `mutation CMSPublicationAuthorization($input:${type}!){${name}(input:$input){pullRequest{id}}}`, variables: { input } }));
        if (result.errors?.length) throw fail(result.errors.some(error => ['FORBIDDEN', 'UNAUTHORIZED'].includes(error.type)) ? 403 : 409, result.errors[0].message || 'GitHub refused the request.');
      };
      let problem;
      try {
        if (!enabled) await mutate('disablePullRequestAutoMerge', 'DisablePullRequestAutoMergeInput', { pullRequestId: pr.id });
        else if (pr.mergeState === 'CLEAN') await mutate('mergePullRequest', 'MergePullRequestInput', { pullRequestId: pr.id, expectedHeadOid: snapshotHead, mergeMethod: 'SQUASH' });
        else await mutate('enablePullRequestAutoMerge', 'EnablePullRequestAutoMergeInput', { pullRequestId: pr.id, expectedHeadOid: snapshotHead, mergeMethod: 'SQUASH' });
      } catch (error) { problem = error; }
      pr = await latestPR(branch);
      if (pr?.state === 'merged' || pr?.state === 'open' && pr.autoMerge === enabled) return done();
      throw fail(problem?.status || 503, enabled ? 'Automatic publication could not be confirmed. Your draft is safe. Check status, then try Publish again.' : 'Cancellation could not be confirmed. The request may still publish. Check status and try again.');
    },
    async getPublicationStatus(area, filename) {
      try {
        const branch = branchFor(area, filename);
        const [head, pr] = await Promise.all([ref(`heads/${branch}`), latestPR(branch)]);
        if (!pr || pr.state === 'closed' && !head) return { state: 'none' };
        return await status(pr, head);
      } catch (error) {
        if ([401, 403].includes(error.status)) throw error;
        return { state: 'checking', message: `Publication status could not be verified: ${error.message}` };
      }
    },
    // Unpublishing needs a working branch holding the current main version.
    async initializeUnpublish({ area, filename, expectedSha }) {
      if (!SHA.test(expectedSha || '')) throw fail(400, 'Reopen the page before unpublishing.');
      await authorize();
      const path = documentPath(area, filename), branch = branchFor(area, filename), mainHead = await ref('heads/main');
      const [original, mainBlob] = await Promise.all([fileText(mainHead, path), blobAt(mainHead, path)]);
      if (original === null || mainBlob !== expectedSha) throw fail(409, 'This page changed on the website since you opened it. Reopen it before unpublishing.');
      if (contentVisibility(original).draft) throw fail(409, 'This page is already unpublished.');
      await unpublishBlockers(mainHead, area, filename, original);
      const current = await getContent(area, filename);
      if (current.hasDraft) {
        if (current.content !== original) throw fail(409, 'This page has saved draft edits. Publish them first, or ask a maintainer to discard them. Nothing was changed.');
        return { head: current.head, document: current };
      }
      try { await request('/git/refs', write({ ref: `refs/heads/${branch}`, sha: mainHead })); }
      catch { await request(`/git/refs/heads/${branch}`, write({ sha: mainHead, force: true }, 'PATCH')); }
      const document = await getContent(area, filename);
      return { head: document.head, document };
    },
  };
}
