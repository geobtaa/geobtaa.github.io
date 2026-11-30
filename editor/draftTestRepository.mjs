import { gitBlobShaBytes, encodeBytes, RAW_BLOB } from './draftStorage.mjs';
import { blobQueryResponse } from './githubTestHelpers.mjs';

// A small in-memory GitHub: commits, trees, refs, pull requests and auto-merge.
// Shared by storage, both API adapters, and browser integration tests.
export async function draftTestRepository(initial = {}) {
  let sequence = 0;
  const objects = new Map(), trees = new Map(), commits = new Map(), refs = new Map(), requests = [];
  const id = () => crypto.randomUUID().replaceAll('-', '').slice(0, 32) + (++sequence).toString(16).padStart(8, '0');
  const makeBlob = async (content, sha) => {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    sha ||= await gitBlobShaBytes(bytes);
    objects.set(sha, bytes); return sha;
  };
  async function makeCommit(files, parent, message = '', author = 'Editor One') {
    const tree = id(); trees.set(tree, new Map(files));
    const sha = id(); commits.set(sha, { sha, tree: { sha: tree }, parents: parent ? [{ sha: parent }] : [], message, author: { name: author, date: '2026-11-16T12:00:00Z' } });
    return sha;
  }
  const initialFiles = new Map();
  for (const [path, value] of Object.entries(initial)) {
    const content = typeof value === 'string' || value instanceof Uint8Array ? value : value.content;
    initialFiles.set(path, { path, mode: '100644', type: 'blob', sha: await makeBlob(content, value.sha) });
  }
  refs.set('refs/heads/main', await makeCommit(initialFiles));
  const filesAt = ref => trees.get(commits.get(refs.get(ref) || refs.get(`refs/heads/${ref}`) || ref).tree.sha);
  const ancestors = sha => { const seen = new Set(), visit = [sha]; while (visit.length) { const next = visit.pop(); if (!next || seen.has(next)) continue; seen.add(next); visit.push(...(commits.get(next)?.parents || []).map(p => p.sha)); } return seen; };
  const mergeBase = (a, b) => { const inB = ancestors(b), visit = [a], seen = new Set(); while (visit.length) { const next = visit.shift(); if (inB.has(next)) return next; if (seen.has(next)) continue; seen.add(next); visit.push(...(commits.get(next)?.parents || []).map(p => p.sha)); } return null; };
  const prNode = pr => ({ number: pr.number, id: pr.node_id, url: pr.html_url, title: pr.title, state: pr.merged_at ? 'MERGED' : pr.state.toUpperCase(), mergedAt: pr.merged_at || null, headRefOid: pr.head.sha, headRepository: { nameWithOwner: pr.head.repo.full_name }, mergeCommit: pr.merge_commit_sha ? { oid: pr.merge_commit_sha } : null, mergeable: pr.conflict ? 'CONFLICTING' : 'MERGEABLE', mergeStateStatus: pr.mergeState || 'BLOCKED', reviewDecision: pr.reviewDecision || null, autoMergeRequest: pr.auto_merge ? { enabledAt: '2026-11-20T00:00:00Z', mergeMethod: 'SQUASH' } : null, commits: { nodes: [{ commit: { statusCheckRollup: { state: pr.checksFailed ? 'FAILURE' : pr.mergeState === 'CLEAN' ? 'SUCCESS' : 'PENDING' } } }] } });
  const repository = { fault: '', pulls: [], objects, trees, commits, refs, requests, unavailable: false, pageSize: 100, autoMergeFailure: false, loseAuthorizationResponse: false, beforeMutation: null, allowAutoMerge: true, allowSquashMerge: true, deleteBranchesOnMerge: true, push: true,
    filesAt,
    compatFiles(prefix) {
      const branchFor = path => refs.has(`refs/heads/cms/drafts/${path.slice('src/content/docs/'.length)}`) ? `refs/heads/cms/drafts/${path.slice('src/content/docs/'.length)}` : 'refs/heads/main';
      return {
        get size() { return new Set([...refs].filter(([ref]) => ref.startsWith('refs/heads/')).flatMap(([, head]) => [...filesAt(head).keys()].filter(path => path.startsWith(prefix)))).size; },
        get(name) { const path = prefix + name, file = filesAt(branchFor(path)).get(path); return file && { sha: file.sha, content: new TextDecoder().decode(objects.get(file.sha)) }; },
        has(name) { return !!this.get(name); },
        set(name, file) {
          const path = prefix + name, branch = branchFor(path), parent = refs.get(branch), files = new Map(filesAt(parent));
          objects.set(file.sha, new TextEncoder().encode(file.content));
          files.set(path, { path, mode: '100644', type: 'blob', sha: file.sha });
          const tree = id(), head = id(); trees.set(tree, files); commits.set(head, { ...commits.get(parent), sha: head, tree: { sha: tree }, parents: [{ sha: parent }] }); refs.set(branch, head);
          return this;
        },
      };
    },
    async put(path, content, { branch = 'main', mode = '100644', sha } = {}) {
      const name = `refs/heads/${branch}`, parent = refs.get(name), files = new Map(filesAt(parent));
      files.set(path, { path, type: 'blob', mode, sha: await makeBlob(content, sha) });
      const head = await makeCommit(files, parent, `Update ${path}`); refs.set(name, head); return head;
    },
    // What GitHub does when a PR's checks pass: squash-merge, then delete the branch.
    async merge(number) {
      const pr = repository.pulls.find(item => item.number === number);
      const main = refs.get('refs/heads/main'), base = mergeBase(pr.head.sha, main), files = new Map(filesAt(main));
      const before = filesAt(base), after = filesAt(pr.head.sha);
      for (const [path, file] of after) if (before.get(path)?.sha !== file.sha) files.set(path, file);
      const sha = await makeCommit(files, main, `${pr.title} (#${pr.number})`); refs.set('refs/heads/main', sha);
      Object.assign(pr, { state: 'closed', merged_at: '2026-11-20T00:00:00Z', merge_commit_sha: sha, auto_merge: false });
      if (repository.deleteBranchesOnMerge && refs.get(`refs/heads/${pr.head.ref}`) === pr.head.sha) refs.delete(`refs/heads/${pr.head.ref}`);
      return sha;
    },
    request: async (path, options = {}) => {
      requests.push({ path, ...options });
      if (repository.unavailable) throw new TypeError('Network unavailable');
      const input = options.body ? JSON.parse(options.body) : {};
      const url = new URL(path || '/', 'https://github.test');
      const fail = status => { throw Object.assign(new Error('GitHub conflict or missing object'), { status }); };
      // Simulate a response lost after GitHub applied a ref update.
      const lose = () => { const fault = repository.fault; repository.fault = ''; if (fault === 'unavailable-after') repository.unavailable = true; if (fault === 'after' || fault === 'unavailable-after') throw new TypeError('Connection lost after update'); };
      if (path === '') return { allow_auto_merge: repository.allowAutoMerge !== false, allow_squash_merge: repository.allowSquashMerge !== false, delete_branch_on_merge: repository.deleteBranchesOnMerge, node_id: 'repo-id', permissions: { push: repository.push } };
      if (/^\/pulls\/\d+$/.test(url.pathname)) {
        const pr = repository.pulls.find(item => item.number === Number(url.pathname.split('/').at(-1)));
        if (!pr) fail(404);
        if (options.method === 'PATCH') { if (input.title) pr.title = input.title; if (input.state && !pr.merged_at) pr.state = input.state; }
        return structuredClone(pr);
      }
      if (url.pathname === '/pulls' && options.method === 'POST') {
        const head = refs.get(`refs/heads/${input.head}`);
        if (!head || repository.pulls.some(pr => pr.head.ref === input.head && pr.state === 'open')) fail(422);
        const number = repository.pulls.length + 1;
        const pr = { number, node_id: `pr-${number}`, title: input.title, state: 'open', html_url: `https://github.com/geobtaa/geobtaa.github.io/pull/${number}`, base: { ref: input.base }, head: { ref: input.head, sha: head, repo: { full_name: 'geobtaa/geobtaa.github.io' } }, auto_merge: false };
        repository.pulls.push(pr); return structuredClone(pr);
      }
      if (path === '/graphql') {
        if (repository.beforeMutation && input.query.startsWith('mutation')) { const hook = repository.beforeMutation; repository.beforeMutation = null; await hook(); }
        if (input.query.includes('query CMSPublicationPR')) {
          // Keep PR heads current, as GitHub does when the branch moves.
          for (const pr of repository.pulls) if (pr.state === 'open' && refs.has(`refs/heads/${pr.head.ref}`)) pr.head.sha = refs.get(`refs/heads/${pr.head.ref}`);
          const nodes = repository.pulls.filter(pr => pr.head.ref === input.variables.head).reverse().map(prNode);
          return { data: { repository: { pullRequests: { nodes } } } };
        }
        if (input.query.includes('mutation CMSPublicationAuthorization')) {
          const value = input.variables.input, pr = repository.pulls.find(item => item.node_id === value.pullRequestId);
          if (repository.autoMergeFailure) return { errors: [{ message: 'Required policy prevents auto-merge', type: 'FORBIDDEN' }] };
          if (!pr || value.expectedHeadOid && value.expectedHeadOid !== pr.head.sha) return { errors: [{ message: 'Head changed', type: 'UNPROCESSABLE' }] };
          if (input.query.includes('mergePullRequest(')) await repository.merge(pr.number);
          else pr.auto_merge = !input.query.includes('disablePullRequestAutoMerge');
          if (repository.loseAuthorizationResponse) { repository.loseAuthorizationResponse = false; fail(503); }
          return { data: { ok: { pullRequest: { id: pr.node_id } } } };
        }
        if (input.query.includes('query CMSFile')) {
          const expression = input.variables.expression, colon = expression.indexOf(':'), head = expression.slice(0, colon), file = commits.has(head) ? filesAt(head).get(expression.slice(colon + 1)) : null;
          return { data: { repository: { object: file ? { oid: file.sha, text: new TextDecoder().decode(objects.get(file.sha)), isTruncated: false } : null } } };
        }
        if (input.query.includes('query CMSContentDiscovery')) {
          const nodes = [...refs].filter(([name]) => name.startsWith('refs/heads/cms/drafts/')).map(([name, head]) => ({ name: name.slice('refs/heads/cms/drafts/'.length), prefix: 'refs/heads/cms/drafts/', target: { oid: head } }));
          const start = Number(input.variables.after || 0), end = start + repository.pageSize;
          return { data: { repository: { ref: { target: { oid: refs.get('refs/heads/main') } }, refs: { nodes: nodes.slice(start, end), pageInfo: { hasNextPage: end < nodes.length, endCursor: String(end) } } } } };
        }
        if (input.query.includes('query CMSContentObjects')) {
          const found = {};
          for (const [, alias, encoded] of input.query.matchAll(/(o\d+):object\(expression:("(?:[^"\\]|\\.)*")/g)) {
            const expression = JSON.parse(encoded), colon = expression.indexOf(':'), head = expression.slice(0, colon), path = expression.slice(colon + 1), files = filesAt(head), file = files.get(path);
            if (file) { found[alias] = file.type === 'blob' ? { oid: file.sha, ...(input.query.includes('isTruncated') ? { text: new TextDecoder().decode(objects.get(file.sha)), isTruncated: false } : {}) } : null; continue; }
            const prefix = path + '/', entries = new Map();
            for (const [name, value] of files) if (name.startsWith(prefix)) {
              const relative = name.slice(prefix.length), first = relative.split('/')[0];
              entries.set(first, relative.includes('/') ? { name: first, type: 'tree', mode: 16384, oid: await gitBlobShaBytes(new TextEncoder().encode(head + ':' + prefix + first)) } : { name: first, type: value.type, mode: parseInt(value.mode, 8), oid: value.sha });
            }
            found[alias] = entries.size ? { oid: await gitBlobShaBytes(new TextEncoder().encode(head + ':' + path)), entries: [...entries.values()] } : null;
          }
          return { data: { repository: found } };
        }
        return blobQueryResponse(input, [...objects].map(([sha, bytes]) => ({ sha, content: new TextDecoder().decode(bytes) })));
      }
      if (url.pathname.startsWith('/contents/')) {
        const name = decodeURIComponent(url.pathname.slice('/contents/'.length)), revision = url.searchParams.get('ref') || 'main';
        const head = refs.get(`refs/heads/${revision}`) || revision;
        if (!commits.has(head)) return fail(404);
        const file = filesAt(head).get(name);
        if (!file) return fail(404);
        return { sha: file.sha, encoding: 'base64', content: encodeBytes(objects.get(file.sha)) };
      }
      if (url.pathname.startsWith('/git/matching-refs/')) {
        const prefix = `refs/${decodeURIComponent(url.pathname.slice('/git/matching-refs/'.length))}`, page = Number(url.searchParams.get('page') || 1);
        return [...refs].filter(([name]) => name.startsWith(prefix)).map(([ref, sha]) => ({ ref, object: { sha } })).slice((page - 1) * 100, page * 100);
      }
      if (url.pathname.startsWith('/git/ref/')) { const name = `refs/${decodeURIComponent(url.pathname.slice('/git/ref/'.length))}`; if (!refs.has(name)) fail(404); return { ref: name, object: { sha: refs.get(name) } }; }
      if (url.pathname === '/git/refs' && options.method === 'POST') {
        if (repository.beforeMutation) { const hook = repository.beforeMutation; repository.beforeMutation = null; await hook(); }
        if (refs.has(input.ref) || !commits.has(input.sha)) fail(422);
        if (repository.fault === 'before') { repository.fault = ''; throw new TypeError('Connection lost before update'); }
        refs.set(input.ref, input.sha); lose(); return { ref: input.ref, object: { sha: input.sha } };
      }
      if (url.pathname.startsWith('/git/refs/') && options.method === 'PATCH') {
        if (repository.beforeMutation) { const hook = repository.beforeMutation; repository.beforeMutation = null; await hook(); }
        const name = `refs/${decodeURIComponent(url.pathname.slice('/git/refs/'.length))}`;
        if (!refs.has(name) || !commits.has(input.sha)) fail(422);
        if (!input.force && !ancestors(input.sha).has(refs.get(name))) fail(422); // Not a fast-forward.
        if (repository.fault === 'before') { repository.fault = ''; throw new TypeError('Connection lost before update'); }
        refs.set(name, input.sha); lose(); return { ref: name, object: { sha: input.sha } };
      }
      if (url.pathname.startsWith('/git/refs/') && options.method === 'DELETE') {
        const name = `refs/${decodeURIComponent(url.pathname.slice('/git/refs/'.length))}`;
        if (!refs.has(name)) fail(422);
        refs.delete(name);
        for (const pr of repository.pulls) if (pr.state === 'open' && `refs/heads/${pr.head.ref}` === name) Object.assign(pr, { state: 'closed', auto_merge: false });
        return null;
      }
      if (url.pathname.startsWith('/git/commits/')) return commits.get(url.pathname.split('/').at(-1)) || fail(404);
      if (url.pathname.startsWith('/git/trees/')) return { truncated: false, tree: [...trees.get(url.pathname.split('/').at(-1)).values()] };
      if (url.pathname.startsWith('/git/blobs/')) { const bytes = objects.get(url.pathname.split('/').at(-1)); if (bytes && options.headers?.Accept === RAW_BLOB) return bytes; return bytes ? { content: encodeBytes(bytes), encoding: 'base64' } : fail(404); }
      if (path === '/git/blobs') return { sha: await makeBlob(Uint8Array.from(atob(input.content), char => char.charCodeAt(0))) };
      if (path === '/git/trees') {
        const files = new Map(trees.get(input.base_tree));
        for (const item of input.tree) files.set(item.path, { ...item, sha: item.sha || await makeBlob(item.content) });
        const sha = id(); trees.set(sha, files); return { sha, tree: [...files.values()] };
      }
      if (path === '/git/commits') { const sha = await makeCommit(trees.get(input.tree), input.parents[0], input.message); commits.get(sha).tree = { sha: input.tree }; return { sha }; }
      if (url.pathname.startsWith('/compare/')) {
        const [base, head] = url.pathname.slice('/compare/'.length).split('...'), found = mergeBase(head, base);
        if (!found) fail(404);
        return { status: head === base ? 'identical' : found === base ? 'ahead' : found === head ? 'behind' : 'diverged', merge_base_commit: { sha: found } };
      }
      throw new Error(`Unexpected GitHub operation: ${path}`);
    },
  };
  repository.fetchImpl = async (input, options) => {
    const url = new URL(String(input));
    const path = url.pathname === '/graphql' ? '/graphql' : url.pathname.replace('/repos/geobtaa/geobtaa.github.io', '') + url.search;
    try { const value = await repository.request(path, options); return value === null ? new Response(null, { status: 204 }) : value instanceof Uint8Array ? new Response(value) : Response.json(value); }
    catch (error) { if (error.status) return Response.json({ message: error.message }, { status: error.status }); throw error; }
  };
  return repository;
}
