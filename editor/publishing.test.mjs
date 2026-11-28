import assert from 'node:assert/strict';
import test from 'node:test';
import { createDraftStore } from './draftStorage.mjs';
import { draftTestRepository } from './draftTestRepository.mjs';

// The whole editing life of a page: one working branch, one PR, merged by GitHub.
const area = 'library', filename = 'report.mdx', path = `src/content/docs/${area}/${filename}`, branch = `refs/heads/cms/drafts/${area}/${filename}`;
const page = body => `---\ntitle: Report\n---\n\n${body}\n`;
const navigation = { 'navigation.groups.json': '[]' };
async function fixture(files = { [path]: page('Original.'), ...navigation }) {
  const repo = await draftTestRepository(files);
  return { repo, store: () => createDraftStore({ request: repo.request }) };
}

test('Save Draft commits to the page branch and never changes main', async () => {
  const { repo, store } = await fixture(), main = repo.refs.get('refs/heads/main');
  const opened = await store().getContent(area, filename);
  assert.equal(opened.hasDraft, false);
  const saved = await store().saveContent({ area, filename, content: page('First edit.'), sha: opened.sha, head: opened.head });
  assert.equal(repo.refs.get(branch), saved.head);
  assert.equal(repo.refs.get('refs/heads/main'), main);
  const reopened = await store().getContent(area, filename);
  assert.equal(reopened.hasDraft, true);
  assert.match(reopened.content, /First edit/);
  const second = await store().saveContent({ area, filename, content: page('Second edit.'), sha: reopened.sha, head: reopened.head });
  assert.equal((await repo.request(`/git/commits/${second.head}`)).parents[0].sha, saved.head);
  // A stale tab cannot overwrite the newer save.
  await assert.rejects(store().saveContent({ area, filename, content: page('Stale.'), sha: opened.sha, head: opened.head }), { status: 409 });
  await assert.rejects(store().saveContent({ area, filename, content: page('Stale.'), sha: reopened.sha, head: reopened.head }), { status: 409 });
  assert.equal(repo.refs.get(branch), second.head);
});

test('Publish opens one PR from the page branch; GitHub merges it and deletes the branch', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Ready.'), sha: opened.sha, head: opened.head });
  const prepared = await store().preparePublication({ area, filename, head: saved.head });
  assert.match(prepared.content, /Ready/);
  const published = await store().publishContent({ area, filename, head: saved.head });
  assert.equal(published.state, 'pr-open');
  assert.equal(published.selectedHead, saved.head, 'the editor sees the revision it published');
  assert.equal(repo.pulls.length, 1);
  assert.equal(repo.pulls[0].head.ref, `cms/drafts/${area}/${filename}`);
  assert.match(repo.pulls[0].title, /^\[CF-Pages-Skip\] Publish: Report$/);
  assert.match(new TextDecoder().decode(repo.objects.get(repo.filesAt(published.snapshotHead).get(path).sha)), /draft: false/);
  // Publishing again while the PR is open reuses it.
  assert.equal((await store().publishContent({ area, filename, head: published.snapshotHead })).number, published.number);
  assert.equal(repo.pulls.length, 1);

  const authorized = await store().setPublicationAutoMerge({ area, filename, snapshotHead: published.snapshotHead, enabled: true });
  assert.equal(authorized.autoMerge, true);
  await repo.merge(published.number);
  assert.equal(repo.refs.has(branch), false, 'GitHub deleted the branch');
  const status = await store().getPublicationStatus(area, filename);
  assert.equal(status.state, 'merged');
  assert.equal(status.selectedHead, saved.head);
  assert.ok(status.mergeHead);
  const live = await store().getContent(area, filename);
  assert.equal(live.hasDraft, false);
  assert.match(live.content, /Ready/);
  assert.equal(live.resumeHead, saved.head, 'an open editor can tell its copy was published');
  assert.equal(live.resumeSourceSha, saved.sha);

  // The still-open editor can keep editing: its copy was published unchanged.
  const next = await store().saveContent({ area, filename, content: page('After publishing.'), sha: saved.sha, head: saved.head });
  assert.equal((await repo.request(`/git/commits/${next.head}`)).parents[0].sha, repo.refs.get('refs/heads/main'));
  assert.equal((await store().getPublicationStatus(area, filename)).newerDraft, true);
});

test('Saving after Publish adds to the same PR', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Typo.'), sha: opened.sha, head: opened.head });
  const published = await store().publishContent({ area, filename, head: saved.head });
  // The editor still holds the pre-publish revision; the save goes on top.
  const fixed = await store().saveContent({ area, filename, content: page('Fixed.'), sha: saved.sha, head: saved.head });
  assert.equal((await repo.request(`/git/commits/${fixed.head}`)).parents[0].sha, published.snapshotHead);
  const status = await store().getPublicationStatus(area, filename);
  assert.equal(status.number, published.number);
  assert.equal(status.snapshotHead, fixed.head);
});

test('a merged branch that GitHub did not delete is not treated as a draft', async () => {
  const { repo, store } = await fixture();
  repo.deleteBranchesOnMerge = false;
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Merged.'), sha: opened.sha, head: opened.head });
  const published = await store().publishContent({ area, filename, head: saved.head }).catch(error => error);
  assert.equal(published.status, 403, 'publishing requires automatic branch deletion');
  repo.deleteBranchesOnMerge = true;
  const request = await store().publishContent({ area, filename, head: saved.head });
  repo.deleteBranchesOnMerge = false;
  await repo.merge(request.number);
  assert.equal(repo.refs.has(branch), true);
  const live = await store().getContent(area, filename);
  assert.equal(live.hasDraft, false);
  const next = await store().saveContent({ area, filename, content: page('Fresh cycle.'), sha: live.sha, head: live.head });
  assert.equal((await repo.request(`/git/commits/${next.head}`)).parents[0].sha, repo.refs.get('refs/heads/main'));
});

test('new pages start as drafts and cannot take an existing URL', async () => {
  const { repo, store } = await fixture();
  const draft = `---\ntitle: New\ndraft: true\n---\n\nBody.\n`;
  await assert.rejects(store().saveContent({ area, filename: 'new.mdx', content: draft.replace('draft: true\n', '') }), /saved as drafts/);
  const created = await store().saveContent({ area, filename: 'new.mdx', content: draft, creationId: 'creation-attempt-0001' });
  assert.equal(repo.refs.get('refs/heads/cms/drafts/library/new.mdx'), created.head);
  // A lost response is replayed rather than duplicated.
  const replay = await store().saveContent({ area, filename: 'new.mdx', content: draft, creationId: 'creation-attempt-0001' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.head, created.head);
  await assert.rejects(store().saveContent({ area, filename: 'report.md', content: draft }), { status: 409 });
  const list = await store().listContent(area);
  assert.deepEqual(list.entries.map(entry => [entry.name, entry.hasDraft]).sort(), [['new.mdx', true], ['report.mdx', false]]);
});

test('Unpublish uses the same branch and PR', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const { head, document } = await store().initializeUnpublish({ area, filename, expectedSha: opened.sha });
  assert.equal(document.hasDraft, true);
  const request = await store().publishContent({ area, filename, head, action: 'unpublish' });
  assert.equal(request.action, 'unpublish');
  assert.match(repo.pulls[0].title, /Unpublish: Report/);
  await repo.merge(request.number);
  assert.match((await store().getContent(area, filename)).content, /draft: true/);
});

test('Unpublish hides the page and keeps saved draft edits; navigation entries block it', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Unpublished edit.'), sha: opened.sha, head: opened.head });
  const { head } = await store().initializeUnpublish({ area, filename, expectedSha: opened.sha });
  assert.equal(head, saved.head, 'the saved draft is reused, not replaced');
  const request = await store().publishContent({ area, filename, head, action: 'unpublish' });
  await repo.merge(request.number);
  const hidden = (await store().getContent(area, filename)).content;
  assert.match(hidden, /draft: true/);
  assert.match(hidden, /Unpublished edit/, 'the edits are kept with the hidden page');
  const linked = await fixture({ [path]: page('Original.'), 'navigation.groups.json': JSON.stringify([{ sidebar: [{ kind: 'link', label: 'Report', link: '/library/report/' }] }]) });
  const live = await linked.store().getContent(area, filename);
  await assert.rejects(linked.store().initializeUnpublish({ area, filename, expectedSha: live.sha }), /navigation/);
});
test('a page changed on main during a draft blocks saving and publishing', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Draft.'), sha: opened.sha, head: opened.head });
  await repo.put(path, page('Changed on the website.'));
  assert.equal((await store().getContent(area, filename)).mainChanged, true);
  await assert.rejects(store().saveContent({ area, filename, content: page('More.'), sha: saved.sha, head: saved.head }), /also changed on the website/);
  await assert.rejects(store().publishContent({ area, filename, head: saved.head }), /also changed on the website/);
  // Unrelated changes on main do not block anything.
  const other = await fixture();
  const start = await other.store().getContent(area, filename);
  const draft = await other.store().saveContent({ area, filename, content: page('Draft.'), sha: start.sha, head: start.head });
  await other.repo.put('src/content/docs/library/other.mdx', page('Other.'));
  assert.equal((await other.store().publishContent({ area, filename, head: draft.head })).state, 'pr-open');
});

test('pending images are committed with the page and found before publishing', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Uint8Array(32)]);
  const upload = await store().uploadImage({ area, documentFilename: filename, filename: 'chart.png', mimeType: 'image/png', bytes });
  const content = page(`![Chart](@images/${upload.path})`);
  const saved = await store().saveContent({ area, filename, content, sha: opened.sha, head: opened.head, assets: [{ filename: 'chart.png', mimeType: 'image/png', content: upload.content }] });
  assert.ok(repo.filesAt(saved.head).has(`src/assets/images/${upload.path}`));
  assert.equal(repo.filesAt('refs/heads/main').has(`src/assets/images/${upload.path}`), false);
  assert.deepEqual([...(await store().getImage(upload.path)).bytes], [...bytes]);
  await assert.rejects(store().saveContent({ area, filename: 'other.mdx', content: `---\ntitle: Other\ndraft: true\n---\n\n![Chart](@images/${upload.path})\n` }), /not saved with this document/);
});

test('Discard saved draft deletes the page branch and returns to the website version', async () => {
  const { repo, store } = await fixture();
  const opened = await store().getContent(area, filename);
  const saved = await store().saveContent({ area, filename, content: page('Abandoned edit.'), sha: opened.sha, head: opened.head });
  const newer = await store().saveContent({ area, filename, content: page('Newer edit.'), sha: saved.sha, head: saved.head });
  await assert.rejects(store().discardDraft({ area, filename, head: saved.head }), /saved this draft since/, 'unseen work is not discarded');
  const request = await store().publishContent({ area, filename, head: newer.head });
  await store().setPublicationAutoMerge({ area, filename, snapshotHead: request.snapshotHead, enabled: true });
  await assert.rejects(store().discardDraft({ area, filename, head: newer.head }), /being published/);
  await store().setPublicationAutoMerge({ area, filename, snapshotHead: request.snapshotHead, enabled: false });
  assert.deepEqual(await store().discardDraft({ area, filename, head: newer.head }), { discarded: true, onWebsite: true });
  assert.equal(repo.refs.has(branch), false);
  assert.equal(repo.pulls[0].state, 'closed', 'GitHub closes the request with the branch');
  const reopened = await store().getContent(area, filename);
  assert.equal(reopened.hasDraft, false);
  assert.match(reopened.content, /Original/);
  // A never-published page has nothing left on the website.
  const created = await store().saveContent({ area, filename: 'new.mdx', content: `---\ntitle: New\ndraft: true\n---\n\nBody.\n` });
  assert.deepEqual(await store().discardDraft({ area, filename: 'new.mdx', head: created.head }), { discarded: true, onWebsite: false });
});
