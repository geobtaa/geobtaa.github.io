import assert from 'node:assert/strict';
import test from 'node:test';
import { editorUrl, parseEditorRoute, routeKey } from '../src/components/editor/editorNavigation.ts';
import { groupRecoveryCopies, parseRecovery, parseRecoveryFile, recoveryFields, recoveryKey, readRecoveryCopies, removeRecovery, restoreRecovery } from '../src/components/editor/editorRecovery.ts';

class Storage {
  data = new Map(); get length() { return this.data.size; } key(index) { return [...this.data.keys()][index] || null; }
  getItem(key) { return this.data.get(key) ?? null; } setItem(key, value) { this.data.set(key, value); } removeItem(key) { this.data.delete(key); }
}
const route = { area: 'updates', filename: '2026-11.mdx' };
const base = { filename: route.filename, sha: 'base-sha', content: 'Authoritative source', title: 'Update', description: '', body: 'Original body', draft: true, date: '2026-11-10', authors: [{ name: 'Staff', title: 'Keep extra data' }], tags: ['Program Updates'], cover: { image: '@images/map.png', alt: 'Map' }, metadata: { sidebar: { hidden: true, attrs: { class: 'keep' } } }, conversion: null };
const copy = (id = 'copy-1', overrides = {}) => ({ version: 1, id, revision: 'revision-1', route, baseSha: base.sha, savedAt: '2026-11-10T15:00:00Z', fields: recoveryFields({ ...base, title: 'Unsaved title', body: '<CmsChipList items="[]" />\n\nUnsaved body.' }), ...overrides });

test('dashboard groups exact document routes, sorts by time, and requires a choice for divergence or uncertain writes', () => {
  const older = copy();
  const latest = copy('new-session', { savedAt: '2026-11-11T15:00:00Z' });
  assert.equal(groupRecoveryCopies([older, latest])[0].needsChoice, false);
  assert.equal(groupRecoveryCopies([older, latest])[0].latest.id, latest.id);
  for (const changed of [
    { ...older, baseSha: 'other-base' },
    { ...older, fields: { ...older.fields, body: 'Different session edits' } },
    { ...older, fields: { ...older.fields, creationAttempt: { id: 'unconfirmed-creation-123456', filename: 'original.mdx' } } },
  ]) assert.equal(groupRecoveryCopies([changed, latest])[0].needsChoice, true);
  const drafts = ['one', 'two'].map(draftId => copy(draftId, { route: { area: 'posts', draftId }, baseSha: null }));
  assert.equal(groupRecoveryCopies([older, latest, ...drafts, copy('other-area', { route: { area: 'posts', filename: route.filename } })]).length, 4);
  assert.deepEqual(older, copy(), 'grouping never modifies or deletes stored records');
});

test('editor URLs round-trip dashboard, lists, nested documents and independent new drafts', () => {
  for (const entry of [{ area: null }, { area: 'posts' }, { area: 'library', filename: 'nested/file-name.md' }, { area: 'updates', draftId: 'local-draft-1' }]) {
    const url = new URL(editorUrl(entry, 'https://editor.example/editor/?keep=1#body'), 'https://editor.example');
    assert.deepEqual(parseEditorRoute(url.href), entry);
    assert.equal(url.searchParams.get('keep'), '1');
  }
  assert.notEqual(routeKey({ area: 'posts', draftId: 'one' }), routeKey({ area: 'posts', draftId: 'two' }));
  for (const query of ['?area=disabled', '?file=one.mdx', '?area=posts&file=', '?area=posts&file=../secret.mdx', '?area=posts&file=%252e%252e/secret.mdx', '?area=posts&new=../bad', '?area=posts&file=a.mdx&new=one', '?area=posts&area=updates']) assert.throws(() => parseEditorRoute('https://editor.example/editor/' + query), /invalid/);
});

test('recovery preserves all editable metadata and content, never credentials or server-only state', () => {
  const fields = recoveryFields({ ...base, token: 'Never store this', commitSha: 'server-only' });
  assert.equal(fields.token, undefined); assert.equal(fields.content, undefined); assert.equal(fields.sha, undefined);
  const record = copy();
  assert.deepEqual(parseRecovery(JSON.stringify(record)), record);
  const restored = restoreRecovery(base, route, record);
  assert.equal(restored.body, record.fields.body); assert.equal(restored.title, record.fields.title);
  assert.deepEqual(restored.authors, base.authors); assert.deepEqual(restored.cover, base.cover); assert.deepEqual(restored.metadata, base.metadata);
  assert.equal(restored.sha, base.sha); assert.equal(restored.content, base.content);
  assert.throws(() => restoreRecovery({ ...base, sha: 'newer' }, route, record), /newer version of this page/);
  assert.throws(() => restoreRecovery(base, { area: 'posts', filename: route.filename }, record), /newer version of this page/);
});

test('recovery storage isolates accounts/workspaces, retains concurrent copies, and conditionally deletes only the reviewed revision', () => {
  const storage = new Storage(); const a = copy(); const b = copy('copy-2', { savedAt: '2026-11-10T16:00:00Z' });
  storage.setItem(recoveryKey('user-one/repo-one', a.id), JSON.stringify(a)); storage.setItem(recoveryKey('user-one/repo-one', b.id), JSON.stringify(b));
  storage.setItem(recoveryKey('user-two/repo-one', a.id), JSON.stringify(a)); storage.setItem(recoveryKey('user-one/repo-two', a.id), JSON.stringify(a));
  assert.deepEqual(readRecoveryCopies(storage, 'user-one/repo-one', route).copies.map(copy => copy.id), ['copy-2', 'copy-1']);
  const newer = { ...a, revision: 'changed-in-another-tab' }; storage.setItem(recoveryKey('user-one/repo-one', a.id), JSON.stringify(newer));
  assert.equal(removeRecovery(storage, 'user-one/repo-one', a), false);
  assert.equal(removeRecovery(storage, 'user-one/repo-one', b), true);
  assert.equal(readRecoveryCopies(storage, 'user-two/repo-one').copies.length, 1);
  assert.deepEqual(readRecoveryCopies(storage, 'user-one/repo-one').copies, [newer]);
});

test('corrupt and malformed recovery records remain untouched and cannot replace authoritative fields', () => {
  const storage = new Storage(); storage.setItem(recoveryKey('scope', 'bad'), '{');
  assert.equal(readRecoveryCopies(storage, 'scope').unreadable, true);
  assert.equal(storage.getItem(recoveryKey('scope', 'bad')), '{');
  for (const record of [copy('one', { version: 2 }), copy('one', { baseSha: null }), copy('one', { fields: { ...copy().fields, sha: 'fake' } }), copy('one', { fields: { ...copy().fields, metadata: { head: 'not a list' } } }), copy('one', { route: { area: 'posts', filename: '../secret.mdx' } })]) assert.equal(parseRecovery(JSON.stringify(record)), null);
  const draftRoute = { area: 'posts', draftId: 'never-saved' };
  const draft = copy('draft', { route: draftRoute, baseSha: null, fields: recoveryFields({ ...base, filename: '', sha: undefined }) });
  draft.fields.creationAttempt = { id: 'a-creation-identifier-12345', filename: 'original-title.mdx' };
  assert.deepEqual(parseRecovery(JSON.stringify(draft)).fields.creationAttempt, draft.fields.creationAttempt);
  const invalidAttempt = { ...draft, fields: { ...draft.fields, creationAttempt: { id: '../invalid', filename: '../secret.mdx' } } };
  assert.equal(parseRecovery(JSON.stringify(invalidAttempt)), null);
  assert.ok(parseRecovery(JSON.stringify(draft)));
  assert.equal(restoreRecovery({ ...base, filename: '', sha: undefined }, draftRoute, draft).sha, undefined);
});

test('recovery binds carried-forward edits to their saved source as well as the main blob', () => {
  const resumed = { ...base, resumeHead: 'a'.repeat(40) };
  const record = copy('resume', { baseResumeHead: resumed.resumeHead });
  assert.ok(parseRecovery(JSON.stringify(record)));
  assert.equal(restoreRecovery(resumed, route, record).title, record.fields.title);
  assert.throws(() => restoreRecovery({ ...resumed, resumeHead: 'b'.repeat(40) }, route, record), /newer version of this page/);
  assert.throws(() => restoreRecovery(resumed, route, copy()), /newer version of this page/);
});
test('pre-merge browser recovery resumes against the verified identical saved source without reverting published visibility', () => {
  const resumed = { ...base, sha: 'main-blob', draft: false, resumeHead: 'a'.repeat(40), resumeSourceSha: base.sha };
  const record = copy();
  assert.equal(restoreRecovery(resumed, route, record).body, record.fields.body);
  assert.equal(restoreRecovery(resumed, route, record).draft, false);
  assert.throws(() => restoreRecovery({ ...resumed, resumeSourceSha: 'newer-source' }, route, record), /newer version of this page/);
});

test('intentional protected removals survive recovery and remain bound to the saved baseline', () => {
  const source = '<Legacy>\nKeep the exact removed source.\n</Legacy>\n';
  const record = copy('removal', { fields: recoveryFields({ ...base, body: 'Replacement.', protectedRemovals: [source] }) });
  const parsed = parseRecovery(JSON.stringify(record));
  assert.deepEqual(parsed.fields.protectedRemovals, [source]);
  assert.deepEqual(restoreRecovery(base, route, parsed).protectedRemovals, [source]);
  assert.throws(() => restoreRecovery({ ...base, sha: 'new-sha' }, route, parsed));
  assert.equal(parseRecovery(JSON.stringify({ ...record, fields: { ...record.fields, protectedRemovals: [null] } })), null);
});


test('backup files validate editable data and stay bound to the open document', () => {
  const record = copy();
  record.fields.protectedRemovals = ['<OldLayout />\n'];
  record.fields.assets = [{filename:'map.png',path:'map.png',mimeType:'image/png',content:'base64-image'}];
  const serialized = JSON.stringify(record);
  const imported = parseRecoveryFile(serialized, route);
  assert.deepEqual(imported, record);
  assert.equal(restoreRecovery(base, route, imported).content, base.content);
  assert.deepEqual(restoreRecovery(base, route, imported).protectedRemovals, record.fields.protectedRemovals);
  assert.deepEqual(restoreRecovery(base, route, imported).assets, record.fields.assets);
  for (const other of [{area:'posts',filename:route.filename},{area:route.area,filename:'other.mdx'},{area:route.area,draftId:'new-1'}]) assert.throws(()=>parseRecoveryFile(serialized,other),/backup is for/);
  for (const value of ['{', 'null', JSON.stringify({...record,version:2}), JSON.stringify({...record,fields:{...record.fields,sha:'pretend-revision'}}), JSON.stringify({...record,fields:{...record.fields,metadata:{year:{invalid:true}}}}), JSON.stringify({...record,route:{area:'updates',filename:'../other.mdx'}})]) assert.throws(()=>parseRecoveryFile(value,route),/valid editor backup/);
  assert.throws(()=>restoreRecovery({...base,sha:'newer-revision'},route,imported),/newer version of this page/);
});

test('never-saved file backups use the new page route while preserving safe creation retry identity', () => {
  const from = {area:'posts',draftId:'original-local-route'}, to = {area:'posts',draftId:'new-local-route'};
  const fields = recoveryFields({...base,filename:'',sha:undefined});
  fields.creationAttempt = {id:'original-creation-attempt-1234',filename:'original-article.mdx'};
  const record = copy('file-copy',{route:from,baseSha:null,fields});
  const imported = parseRecoveryFile(JSON.stringify(record),to);
  assert.deepEqual(imported.route,to);
  assert.deepEqual(imported.fields.creationAttempt,fields.creationAttempt);
  assert.deepEqual(record.route,from,'reading the file never rewrites its original identity');
  assert.equal(restoreRecovery({...base,sha:undefined,filename:''},to,imported).sha,undefined);
  assert.throws(()=>parseRecoveryFile(JSON.stringify(record),{area:'library',draftId:'new-local-route'}),/backup is for/);
});
