import assert from 'node:assert/strict';
import test from 'node:test';
import {createDraftStore} from './draftStorage.mjs';
import {draftTestRepository} from './draftTestRepository.mjs';
import {parsePage,savePage} from './page.mjs';
import {publicationTestClient} from './publicationTestHelpers.mjs';
const source='---\ntitle: Page\n---\n\nOriginal.';
test('light discovery lists main and new drafts in two calls, without editing authority or history/asset reads',async()=>{
 const repo=await draftTestRepository({'src/content/docs/library/main.mdx':source});
 const saved=await savePage(createDraftStore({request:repo.request}),'library','new.mdx',{title:'New',description:'',body:'Saved.'});
 for(let i=0;i<60;i++)await repo.put('src/content/docs/library/new.mdx',saved.content+`\nEdit ${i}.`,{branch:saved.branch});
 const start=repo.requests.length,refs=[...repo.refs],list=await createDraftStore({request:repo.request}).discoverContent('library');
 assert.equal(repo.requests.length-start,2);assert.equal(list.entries.length,2);assert.equal(list.complete,true);
 assert.equal(list.entries.find(e=>e.name==='main.mdx').onMain,true);assert.equal(list.entries.find(e=>e.name==='new.mdx').draftHint,'saved');
 for(const row of list.entries)for(const field of ['head','sha','hasDraft','draft','content','route'])assert.equal(Object.hasOwn(row,field),false,field);
 assert.ok(repo.requests.slice(start).every(r=>r.body?.includes('query CMSContent')));assert.deepEqual([...repo.refs],refs);
});
test('nested directories are completely walked at a pinned main OID, including areas containing only new drafts',async()=>{
 const repo=await draftTestRepository({'src/content/docs/library/nested/page.md':source,'src/content/docs/library/_hidden.mdx':source});
 let list=await createDraftStore({request:repo.request}).discoverContent('library');assert.deepEqual(list.entries.map(e=>e.name),['nested/page.md']);
 await savePage(createDraftStore({request:repo.request}),'guides','new.mdx',{title:'New',description:'',body:'Saved.'});
 list=await createDraftStore({request:repo.request}).discoverContent('guides');assert.equal(list.entries[0].onMain,false);
});
test('discovery rejects incomplete pagination, permission errors and missing immutable tree fields',async()=>{
 const repo=await draftTestRepository({'src/content/docs/library/page.mdx':source});
 for(const fault of ['cursor','denied','tree']){
  const request=async(path,options)=>{const result=await repo.request(path,options);if(options?.body?.includes('query CMSContentDiscovery')){if(fault==='cursor')result.data.repository.refs.pageInfo={hasNextPage:true,endCursor:null};if(fault==='denied')result.errors=[{type:'FORBIDDEN'}];}if(fault==='tree'&&options?.body?.includes('query CMSContentObjects'))result.data.repository.o0.entries=null;return result;};
  await assert.rejects(createDraftStore({request}).discoverContent('library'),{status:fault==='denied'?403:503});
 }
});

test('Unpublished changes compares saved editorial content, ignoring only publication metadata and YAML presentation', async () => {
 const path='src/content/docs/library/page.mdx';
 const original='---\ntitle: Page\npagefind: false\nsidebar:\n  hidden: true\n---\n\nOriginal.';
 const repo=await draftTestRepository({[path]:original}),store=()=>createDraftStore({request:repo.request});
 const opened=await store().getContent('library','page.mdx');
 const saved=await savePage(store(),'library','page.mdx',{...opened,...parsePage(original),body:'New saved work.'});
 const refs=[...repo.refs];
 assert.equal((await store().discoverContent('library')).entries[0].unpublishedChanges,true);
 assert.deepEqual([...repo.refs],refs);
 for(const variant of [saved.content,saved.content.replace('title: Page','draft: true # Publication flag only\ntitle: Page'),saved.content.replace('title: Page','title: "Page"')]) {
  await repo.put(path,variant);
  assert.equal((await store().discoverContent('library')).entries[0].unpublishedChanges ?? false,false);
 }
 for(const variant of [saved.content.replace('pagefind: false','pagefind: true'),saved.content.replace('hidden: true','hidden: false'),saved.content+'\nMore content.']) {
  await repo.put(path,variant);
  assert.equal((await store().discoverContent('library')).entries[0].unpublishedChanges,true);
 }
});
test('incomplete comparison evidence shows Needs review instead of claiming unpublished changes', async () => {
 const repo=await draftTestRepository({'src/content/docs/library/page.mdx':source}),store=()=>createDraftStore({request:repo.request});
 const opened=await store().getContent('library','page.mdx');
 await savePage(store(),'library','page.mdx',{...opened,...parsePage(source),body:'Saved edits.'});
 for(const fault of ['truncated','missing','identity']) {
  const request=async(path,options)=>{
   const result=await repo.request(path,options);
   if(options?.body?.includes('query CMSContentObjects') && options.body.includes('isTruncated')) {
    const value=result.data.repository.o1;
    if(fault==='truncated')value.isTruncated=true;
    if(fault==='missing')delete value.text;
    if(fault==='identity')value.oid='0'.repeat(40);
   }
   return result;
  };
  const list=await createDraftStore({request}).discoverContent('library');
  assert.equal(list.entries[0].needsReview,true);assert.equal(list.entries[0].unpublishedChanges,undefined);assert.equal(list.complete,false);
 }
});
