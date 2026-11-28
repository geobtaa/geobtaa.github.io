import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPublicationPolicy } from './publicationPolicy.mjs';

const settings = { allow_squash_merge: true, allow_auto_merge: true, delete_branch_on_merge: true };
const repo = overrides => async path => { assert.equal(path, ''); return { ...settings, ...overrides }; };

test('publishing needs squash merge, auto-merge and automatic head-branch deletion', async () => {
  await verifyPublicationPolicy(repo({}));
  await assert.rejects(verifyPublicationPolicy(repo({ allow_squash_merge: false })), /squash merging/);
  await assert.rejects(verifyPublicationPolicy(repo({ allow_auto_merge: false })), /auto-merge/);
  await assert.rejects(verifyPublicationPolicy(repo({ delete_branch_on_merge: false })), /delete head branches/);
  // Manual (maintainer) submission does not need auto-merge.
  await verifyPublicationPolicy(repo({ allow_auto_merge: false, delete_branch_on_merge: false }), { manual: true });
  await assert.rejects(verifyPublicationPolicy(() => { throw Object.assign(new Error('Down'), { status: 503 }); }), /Cannot read repository settings/);
});
