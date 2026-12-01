import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { parseHTML } from 'linkedom';
import { chrome, withEditorBrowser } from '../editor/browserHarness.mjs';

const directory = resolve('dist-editor');

test('help is static, includes all guides, and preserves section and documentation links', async () => {
  for (const page of ['help/', 'help/blocks/', 'help/testing-and-merging/']) {
    const { document } = parseHTML(await readFile(`${directory}/${page}index.html`, 'utf8'));
    assert.ok(document.querySelector('main article h1'));
    assert.equal(document.querySelector('astro-island'), null, 'Help must work without the React editor or sign-in');
    assert.ok(document.querySelector('table'), 'Markdown tables are rendered');
    for (const anchor of document.querySelectorAll('a[href]')) {
      const url = new URL(anchor.getAttribute('href'), `https://gin-editor.netlify.app/${page}`);
      if (url.origin !== 'https://gin-editor.netlify.app' || url.pathname === '/') continue;
      assert.ok(url.pathname.startsWith('/help/'), `Unexpected local link: ${url}`);
      const { document: target } = parseHTML(await readFile(`${directory}${url.pathname}index.html`, 'utf8'));
      if (url.hash) assert.ok(target.getElementById(decodeURIComponent(url.hash.slice(1))), `Missing section: ${url}`);
    }
  }
  const { document } = parseHTML(await readFile(`${directory}/help/index.html`, 'utf8'));
  assert.ok(document.getElementById('troubleshooting-and-common-errors'));
  assert.ok(document.querySelector('a[href="/help/testing-and-merging/"]'));
  assert.ok(document.querySelector('a[href="/help/blocks/"]'));
  assert.equal(document.getElementById('block-types'), null, 'Detailed block documentation lives on its own page');
  const { document: blocks } = parseHTML(await readFile(`${directory}/help/blocks/index.html`, 'utf8'));
  assert.deepEqual([...blocks.querySelectorAll('[data-block-example]')].map(node => node.getAttribute('data-block-example')), ['text', 'callout', 'card', 'card-grid', 'link-card', 'link-button', 'link-showcase', 'image-showcase', 'chip-list', 'metrics', 'badge']);
  assert.ok(blocks.getElementById('add-move-or-remove-blocks'));
  assert.ok(blocks.getElementById('protected-blocks-on-existing-pages'));
});

test('CMS artifact contains only the editor and support files, with its complete local dependency graph', async () => {
  const files = await readdir(directory);
  const expected = ['404.html', '_astro', 'help', '_redirects', '_routes.json', 'index.html'];
  try { await readFile('public/_headers'); expected.push('_headers'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  assert.deepEqual(files.sort(), expected.sort());
  assert.equal(await readFile(directory + '/_routes.json', 'utf8'), await readFile('public/_routes.json', 'utf8'));
  assert.equal(await readFile(directory + '/_redirects', 'utf8'), '/editor / 302\n/editor/ / 302\n');
  const { document } = parseHTML(await readFile(directory + '/index.html', 'utf8'));
  assert.equal(document.querySelector('meta[name=robots]').content, 'noindex, nofollow');
  const island = document.querySelector('astro-island');
  const references = [...document.querySelectorAll('link[rel=stylesheet], script[src]')].map(node => node.getAttribute('href') || node.getAttribute('src'));
  references.push(island.getAttribute('component-url'), island.getAttribute('renderer-url'));
  assert.ok(references.every(path => path.startsWith('/_astro/') && !path.includes('..')));
  // Resolve actual imports (including split runtime chunks and CSS dependencies).
  await build({ entryPoints: references.map(path => directory + path), bundle: true, write: false,
    outdir: directory + '/__validation', logLevel: 'silent', external: ['https://*', 'http://*'],
    loader: { '.woff': 'file', '.woff2': 'file', '.png': 'file', '.svg': 'file' } });
});

test('built CMS hydrates at root, preserves OAuth deep links, images and public preview links', {
  skip: chrome || process.env.CI ? false : 'Set CHROME_BIN to an installed Chrome/Chromium executable.', timeout: 120_000,
}, async () => {
  const body = '[Public document](/library/example/)\n\n![Repository image](@images/example.png)\n\n<LinkCard title="Public card" href="/projects/curation/" />\n\n<LinkButton href="/guides/">Public button</LinkButton>';
  const record = { filename: 'example.mdx', sha: 'loaded', title: 'Built CMS', description: '', draft: true, metadata: {}, body, content: '---\ntitle: Built CMS\n---\n\n' + body };
  const fixture = `window.requests = [];
    window.fetch = async (url, options = {}) => {
      const path = new URL(String(url), location.origin).pathname;
      window.requests.push({path, method: options.method || 'GET'});
      if (path === '/api/session') return Response.json({authenticated: true, login: 'tester'});
      if (path === '/api/content/library/example.mdx') return Response.json(${JSON.stringify(record)});
      throw new Error('Unexpected API request: ' + path);
    };`;
  await withEditorBrowser(fixture, async ({ evaluate, waitFor }) => {
    await waitFor('!!document.querySelector(".body-editor .tiptap")');
    assert.equal(await evaluate('location.pathname'), '/');
    assert.deepEqual(await evaluate(`(() => { const a = document.querySelector('.application-header a[aria-label="User guide (opens in a new tab)"]'); return { path: new URL(a.href).pathname, target: a.target, rel: a.rel }; })()`), { path: '/help/', target: '_blank', rel: 'noopener noreferrer' });
    await evaluate(`[...document.querySelectorAll('.editor-mode-toggle button')].find(button => button.textContent === 'Preview').click()`);
    await waitFor('document.querySelectorAll(".cms-preview a[href]").length === 3');
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.cms-preview a[href]')].map(a => ({href: a.href, target: a.target, rel: a.rel}))`), [
      { href: 'https://gin.btaa.org/library/example/', target: '_blank', rel: 'noopener noreferrer' },
      { href: 'https://gin.btaa.org/projects/curation/', target: '_blank', rel: 'noopener noreferrer' },
      { href: 'https://gin.btaa.org/guides/', target: '_blank', rel: 'noopener noreferrer' },
    ]);
    assert.equal(await evaluate('new URL(document.querySelector(".cms-preview img").src).pathname'), '/api/images/file/example.png');
    await waitFor('document.querySelector(".cms-preview img").naturalWidth > 0');
    assert.equal(await evaluate('document.querySelector(".top-save").disabled'), true);
    assert.equal(await evaluate('window.requests.some(request => request.method !== "GET")'), false);
    assert.equal(await evaluate('document.querySelector("astro-island").hasAttribute("ssr")'), false);
    const assets = await evaluate(`performance.getEntriesByType('resource').filter(entry => new URL(entry.name).pathname.startsWith('/_astro/')).map(entry => ({name: entry.name, status: entry.responseStatus}))`);
    assert.ok(assets.length >= 4);
    assert.ok(assets.every(asset => asset.status === 200), JSON.stringify(assets));
  }, { builtDirectory: 'dist-editor', chromeStartupTimeout: 45_000, initialSearch: '?area=library&file=example.mdx#body',
    images: { 'example.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aIo0AAAAASUVORK5CYII=', 'base64') },
  });

  await withEditorBrowser(`window.fetch = async () => Response.json({authenticated: false});`, async ({ evaluate, waitFor }) => {
    await waitFor('!!document.querySelector("a.button.primary")');
    assert.equal(await evaluate(`document.querySelector('.application-header a[aria-label="User guide (opens in a new tab)"]').getAttribute('href')`), '/help/');
    assert.equal(await evaluate(`new URL(document.querySelector('a.button.primary').href).searchParams.get('returnTo')`), '/?area=library&file=example.mdx#body');
    await evaluate(`document.querySelector('.application-header a[aria-label="User guide (opens in a new tab)"]').setAttribute('target', '_self'); document.querySelector('.application-header a[aria-label="User guide (opens in a new tab)"]').click()`);
    await waitFor('!!document.querySelector("main article #sign-in-and-find-a-page")');
    assert.equal(await evaluate('location.pathname'), '/help/');
    assert.equal(await evaluate('document.querySelector("astro-island")'), null);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true);
  }, { builtDirectory: 'dist-editor', chromeStartupTimeout: 45_000, initialSearch: '?area=library&file=example.mdx#body' });
});
