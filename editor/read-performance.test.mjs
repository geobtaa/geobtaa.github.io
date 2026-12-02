import assert from 'node:assert/strict';
import test from 'node:test';
import { createDraftStore } from './draftStorage.mjs';
import { draftTestRepository } from './draftTestRepository.mjs';
import { savePage, parsePage } from './page.mjs';

test('concurrent verification still fails closed on incomplete trees and a fresh store sees changed drafts', async () => {
  const repo=await draftTestRepository();
  const saved=await savePage(createDraftStore({request:repo.request}),'library','one.mdx',{title:'One',description:'',body:'First.'});
  const opened=await createDraftStore({request:repo.request}).getContent('library','one.mdx');
  await savePage(createDraftStore({request:repo.request}),'library','one.mdx',{...opened,...parsePage(opened.content),body:'Changed.'});
  assert.notEqual((await createDraftStore({request:repo.request}).getContent('library','one.mdx')).head,saved.head);
  const refs=[...repo.refs];
  await assert.rejects(createDraftStore({request:async(path,options)=>{const result=await repo.request(path,options);return path.startsWith('/git/trees/')?{...result,truncated:true}:result;}}).listContent('library'),/tree is incomplete/);
  assert.deepEqual([...repo.refs],refs);
});
