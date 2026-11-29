import assert from 'node:assert/strict';
import test from 'node:test';
import sharp from 'sharp';
import { setTimeout as delay } from 'node:timers/promises';
import { chrome, withEditorBrowser } from './browserHarness.mjs';

const png = await sharp({ create: { width: 160, height: 100, channels: 3, background: '#0e7490' } }).png().toBuffer();
const legacy = '<CenterLayout class="legacy">\n![Protected](@images/private.png "Keep caption")\n<Other value={expression} />\n</CenterLayout>\n';
const libraryNames = ['original.png', 'replacement.png', ...Array.from({ length: 12 }, (_, index) => `sample-${index}.png`)];
const originalImage = "![Original alt](@images//original.png 'Original caption')";
const precedingText = Array.from({ length: 24 }, (_, index) => `Paragraph ${index + 1} before the image.`).join('\n\n');
const fixture = (body = `Before\n\n${precedingText}\n\n${originalImage}\n\nAfter\n\n${legacy}`) => `import React from 'react';
import { createRoot } from 'react-dom/client';
import ProjectEditor from '../src/components/editor/ProjectEditor.tsx';
import '../src/components/editor/editor.css';
window.record = { filename: 'images.mdx', path: 'src/content/docs/posts/images.mdx', sha: 'loaded', content: '', title: 'Images', description: '', draft: true, body: ${JSON.stringify(body)}, date: '2026-10-24', excerpt: '', authors: [], tags: [], cover: null };
window.writes = [];
window.confirm = () => true;
window.fetch = async (url, options = {}) => {
  const path = new URL(String(url), location.origin).pathname.replace('/__mock-gateway', '');
  if (path === '/api/session') return Response.json({ authenticated: true, login: 'test-editor' });
  if (path === '/api/images' && options.method === 'POST') { window.upload = JSON.parse(options.body); return Response.json({ ...window.upload, path: 'uploaded.png' }); }
  if (path === '/api/images') return Response.json({ images: ${JSON.stringify(libraryNames)}.map(name => ({ name, path: name, sha: name })) });
  if (path === '/api/content/posts') return Response.json({ branch: 'custom-cms', entries: [{ name: 'images.mdx', path: 'src/content/docs/posts/images.mdx', sha: window.record.sha, draft: true, visibilityKnown: true }] });
  if (path === '/api/content/posts/images.mdx') {
    if (options.method === 'PUT') { const fields = JSON.parse(options.body); window.writes.push(fields); window.record = { ...window.record, ...fields, sha: 'saved-' + window.writes.length, commitSha: 'commit-' + window.writes.length }; }
    return Response.json(window.record);
  }
  throw new Error('Unexpected API call: ' + path);
};
createRoot(document.getElementById('root')).render(React.createElement(ProjectEditor));`;

test('image controls insert, edit, cancel, render real images, and preserve Markdown through save/reopen', {
  skip: chrome ? false : 'Set CHROME_BIN to an installed Chrome/Chromium executable.', timeout: 45_000,
}, async () => {
  await withEditorBrowser(fixture(), async ({ evaluate, waitFor, send }) => {
    const click = async (text, scope = 'document') => {
      await waitFor(`!![...${scope}.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === ${JSON.stringify(text)} && !button.disabled)`);
      await evaluate(`[...${scope}.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === ${JSON.stringify(text)}).click()`);
    };
    const fill = async (label, value) => {
      await waitFor(`!![...document.querySelectorAll('.image-picker label')].find(label => label.textContent.startsWith(${JSON.stringify(label)}))?.querySelector('input')`);
      await evaluate(`(() => { const input = [...document.querySelectorAll('.image-picker label')].find(label => label.textContent.startsWith(${JSON.stringify(label)})).querySelector('input'); input.focus(); input.select(); })()`);
      await send('Input.insertText', { text: value });
    };
    await waitFor('!!document.querySelector(".dashboard-card")');
    await evaluate('[...document.querySelectorAll(".dashboard-card")].find(button => button.textContent.includes("Blog Posts")).click()');
    await waitFor('!!document.querySelector(".project-list button")');
    await evaluate('document.querySelector(".project-list button").click()');
    await waitFor('document.querySelector(".editor-image img")?.naturalWidth > 0');
    assert.equal(await evaluate('document.querySelector(".editor-image figcaption").textContent'), 'Original caption');
    assert.equal(await evaluate('document.querySelector(".image-edit-action").offsetWidth'), 0, 'unselected images hide the action');
    // Select an image in the document and use its nearby editing action.
    const selectImage = async (index = 0) => {
      await delay(550); // ProseMirror treats rapid clicks at the same coordinates as a double-click.
      const point = await evaluate(`(() => { const image = document.querySelectorAll('.editor-image img')[${index}]; image.scrollIntoView({ block: 'center' }); const r = image.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
      await waitFor('document.querySelector(".ProseMirror-selectednode .image-edit-action")?.offsetWidth > 0');
    };
    await selectImage();
    assert.ok(await evaluate('document.querySelector(".toolbar").getBoundingClientRect().bottom < 0'), 'editing works with the toolbar scrolled out of view');
    const editPoint = await evaluate(`(() => { const r = document.querySelector('.ProseMirror-selectednode .image-edit-action').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...editPoint, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...editPoint, button: 'left', clickCount: 1 });
    await waitFor('!!document.querySelector(".image-picker")');
    await waitFor('document.querySelectorAll(".image-grid button").length === 6');
    await click('Next', 'document.querySelector(".image-pagination")');
    await waitFor('document.querySelector(".image-pagination span")?.textContent === "Page 2 of 3"');
    await fill('Find an existing image', 'original');
    await waitFor('document.querySelectorAll(".image-grid button").length === 1 && !document.querySelector(".image-pagination")');
    await fill('Find an existing image', 'sample');
    await waitFor('document.querySelectorAll(".image-grid button").length === 6');
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
    await evaluate('document.querySelector(".image-picker-body").scrollTop = 0');
    const mobile = await evaluate(`(() => {
      const dialog = document.querySelector('.image-picker');
      const footer = dialog.querySelector('.image-picker-actions').getBoundingClientRect();
      const fields = dialog.querySelector('.image-picker-fields').getBoundingClientRect();
      return { footerTop: footer.top, footerBottom: footer.bottom, fieldsBottom: fields.bottom, overflow: dialog.scrollWidth > dialog.clientWidth };
    })()`);
    assert.ok(mobile.fieldsBottom <= mobile.footerTop, 'image details are visible above the footer on mobile');
    assert.ok(mobile.footerBottom <= 740, 'actions stay inside the mobile viewport');
    assert.equal(mobile.overflow, false);
    const wheel = await evaluate(`(() => {
      const body = document.querySelector('.image-picker-body'); body.scrollTop = body.scrollHeight;
      const grid = document.querySelector('.image-grid').getBoundingClientRect();
      const bounds = body.getBoundingClientRect();
      return { x: grid.left + 20, y: Math.min(grid.bottom, bounds.bottom) - 20, before: body.scrollTop };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: wheel.x, y: wheel.y, deltaX: 0, deltaY: -160 });
    await waitFor(`document.querySelector('.image-picker-body').scrollTop < ${wheel.before}`);
    assert.equal(await evaluate('document.querySelector(".image-grid").scrollTop'), 0, 'the grid has no nested scrollbar');
    await send('Emulation.setDeviceMetricsOverride', { width: 800, height: 600, deviceScaleFactor: 1, mobile: false });
    assert.equal(await evaluate('[...document.querySelectorAll(".image-picker label")].find(label => label.textContent === "Caption").querySelector("input").value'), 'Original caption');
    await fill('Caption', 'Canceled caption');
    await click('Cancel', 'document.querySelector(".image-picker")');
    await waitFor('!document.querySelector(".image-picker")');
    // ProseMirror counts clicks at the same coordinates within 500ms as a double click.
    await delay(550);
    await selectImage();
    assert.equal(await evaluate('document.querySelector(".editor-image figcaption").textContent'), 'Original caption');
    await click('Edit image', 'document.querySelector(".ProseMirror-selectednode")');
    await fill('Image source', '@images/replacement.png');
    await fill('Alt text', 'Replacement alt');
    await fill('Caption', 'Replacement "caption"');
    await click('Apply changes', 'document.querySelector(".image-picker")');
    await waitFor('document.querySelector(".editor-image img")?.naturalWidth > 0 && document.querySelector(".editor-image img").alt === "Replacement alt"');
    assert.equal(await evaluate('document.querySelector(".editor-image figcaption").textContent'), 'Replacement "caption"');
    // Nearby presets apply only to this image and preserve its ratio.
    await selectImage();
    await click('Left', 'document.querySelector(".ProseMirror-selectednode")');
    assert.equal(await evaluate('document.querySelectorAll(".image-format-controls input, .image-resize-handle").length'), 0);
    await evaluate(`const size = document.querySelector('.ProseMirror-selectednode .image-format-controls select'); size.value = '240'; size.dispatchEvent(new Event('change', { bubbles: true }));`);
    await waitFor('document.querySelector(".editor-image").style.width === "240px"');
    const ratio = await evaluate(`(() => { const r = document.querySelector('.editor-image img').getBoundingClientRect(); return r.width / r.height; })()`);
    assert.ok(Math.abs(ratio - 1.6) < .02, 'resizing preserves the image aspect ratio');
    await click('Right', 'document.querySelector(".ProseMirror-selectednode")');
    await waitFor('document.querySelector(".editor-image").dataset.align === "right" && document.querySelector(".editor-image").style.width === "240px"');
    await waitFor('!document.querySelector(".top-save").disabled'); await evaluate('document.querySelector(".top-save").click()');
    await waitFor('window.writes.length === 1');
    assert.ok((await evaluate('window.record.body')).includes(legacy));
    assert.match(await evaluate('window.record.body'), /!\[Replacement alt\]\(@images\/replacement.png "Replacement \\"caption\\""\)/);
    // Reopen through the actual page editor and gateway response.
    await waitFor('!document.querySelector(".editor-navigation .back").disabled');
    await evaluate('document.querySelector(".editor-navigation .back").click()');
    await waitFor('!!document.querySelector(".project-list button")');
    await evaluate('document.querySelector(".project-list button").click()');
    await waitFor('document.querySelector(".editor-image img")?.alt === "Replacement alt"');
    assert.equal(await evaluate('document.querySelector(".editor-image figcaption").textContent'), 'Replacement "caption"');
    assert.match(await evaluate('window.record.body'), /<figure data-cms-image="true" data-align="right" data-width="240">/);
    assert.equal(await evaluate('document.querySelector(".editor-image").style.width'), '240px');
    await selectImage();
    await click('Center', 'document.querySelector(".ProseMirror-selectednode")');
    await waitFor('document.querySelector(".editor-image").dataset.align === "center"');
    await click('Reset formatting', 'document.querySelector(".ProseMirror-selectednode")');
    await waitFor('document.querySelector(".editor-image").dataset.formatted === "false"');
    // Upload through the existing picker, then insert a second image without a caption.
    await click('Image');
    await evaluate(`(() => { const input = document.querySelector('.image-picker input[type=file]'); const data = new DataTransfer(); data.items.add(new File([Uint8Array.from(atob('${png.toString('base64')}'), c => c.charCodeAt(0))], 'uploaded.png', { type: 'image/png' })); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor('!!window.upload && [...document.querySelectorAll(".image-picker label")].find(label => label.textContent.startsWith("Image source")).querySelector("input").value === "@images/uploaded.png"');
    await fill('Alt text', 'Uploaded alt');
    await fill('Caption', 'Uploaded caption');
    await click('Insert image', 'document.querySelector(".image-picker")');
    await waitFor('document.querySelectorAll(".editor-image").length === 2');
    await click('Image');
    await waitFor('!!document.querySelector(".image-grid button")');
    await evaluate('[...document.querySelectorAll(".image-grid button")].find(button => button.textContent === "original.png").click()');
    await fill('Alt text', 'No caption');
    await click('Insert image', 'document.querySelector(".image-picker")');
    await waitFor('document.querySelectorAll(".editor-image").length === 3');
    await waitFor('!document.querySelector(".top-save").disabled'); await evaluate('document.querySelector(".top-save").click()');
    await waitFor('window.writes.length === 2');
    const saved = await evaluate('window.record.body');
    assert.match(saved, /!\[Uploaded alt\]\(@images\/uploaded.png "Uploaded caption"\)/);
    assert.match(saved, /!\[No caption\]\(@images\/original.png\)/);
    assert.ok(saved.includes(legacy));
    assert.equal(saved.includes('data-cms-image'), false, 'reset returns to ordinary Markdown');
    await waitFor('!document.querySelector(".editor-navigation .back").disabled');
    await evaluate('document.querySelector(".editor-navigation .back").click()');
    await waitFor('!!document.querySelector(".project-list button")');
    await evaluate('document.querySelector(".project-list button").click()');
    await waitFor('document.querySelectorAll(".editor-image").length === 3 && [...document.querySelectorAll(".editor-image img")].every(image => image.complete && image.naturalWidth > 0)');
    assert.equal(await evaluate('[...document.querySelectorAll(".editor-image figcaption")].some(caption => caption.textContent === "Uploaded caption")'), true);
    assert.equal(await evaluate(`document.querySelector('.editor-image img[alt="No caption"]').closest('.editor-image').querySelector('figcaption').hidden`), true);
    assert.equal(await evaluate('[...document.querySelectorAll(".editor-image img")].every(image => image.complete && image.naturalWidth > 0)'), true);
  }, { images: Object.fromEntries([...libraryNames, 'uploaded.png'].map(name => [name, png])) });
});

test('tiny and custom images stay unchanged on open and remain selectable; presets survive save/reopen and responsive Preview', {
  skip: chrome ? false : 'Set CHROME_BIN to an installed Chrome/Chromium executable.', timeout: 45_000,
}, async () => {
  const formatted = width => `<figure data-cms-image="true" data-align="right" data-width="${width}">\n\n${originalImage}\n\n</figure>`;
  const body = [5, 137, 9600].map(formatted).join('\n\n') + '\n\nAfter';
  await withEditorBrowser(fixture(body), async ({ evaluate, waitFor, send }) => {
    const click = async (label, scope) => {
      await evaluate(`[...document.querySelector(${JSON.stringify(scope)}).querySelectorAll('button')].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`);
    };
    await waitFor('document.querySelector(".editor-image img")?.naturalWidth > 0');
    assert.equal(await evaluate('document.querySelector(".top-save").disabled'), true);
    assert.equal(await evaluate('document.querySelector(".body-editor .tiptap").editor.getMarkdown()'), body);
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".image-format-controls select")].map(select => select.selectedOptions[0].textContent)'), ['Custom (5px)', 'Custom (137px)', 'Custom (9600px)']);
    const point = await evaluate(`(() => {
      const figure = document.querySelector('.editor-image'); figure.scrollIntoView({ block: 'center' });
      const bounds = figure.getBoundingClientRect();
      return { x: bounds.left + 20, y: bounds.top + 20, width: bounds.width, height: bounds.height,
        imageWidth: figure.querySelector('img').getBoundingClientRect().width,
        captionWidth: figure.querySelector('figcaption').getBoundingClientRect().width };
    })()`);
    assert.equal(point.imageWidth, 5, 'selection area does not enlarge the saved image');
    assert.ok(point.width >= 192 && point.height >= 44, 'tiny images have a usable selection area');
    assert.ok(point.captionWidth >= 192, 'captions remain readable in the editing selection area');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
    await waitFor('document.querySelector(".editor-image").classList.contains("ProseMirror-selectednode")');
    assert.ok(await evaluate('document.querySelector(".editor-image .image-format-controls select").offsetWidth > 0'));
    await click('Edit image', '.editor-image');
    await waitFor('!!document.querySelector(".image-picker")');
    await click('Cancel', '.image-picker');
    assert.equal(await evaluate('document.querySelector(".top-save").disabled'), true);
    // A metadata edit enables saving without changing the image source.
    await evaluate('document.querySelector(".editor-fields input[required]").focus()');
    await send('Input.insertText', {text: 'Revised '});
    await waitFor('!document.querySelector(".top-save").disabled'); await evaluate('document.querySelector(".top-save").click()');
    await waitFor('window.writes.length === 1 && !document.querySelector(".editor-navigation .back").disabled');
    assert.equal(await evaluate('window.record.body'), body);
    await click('Preview', '.editor-mode-toggle');
    await waitFor('!!document.querySelector(".cms-preview img")');
    assert.equal(await evaluate('document.querySelector(".cms-preview img").getBoundingClientRect().width'), 5);
    await click('Edit', '.editor-mode-toggle');
    for (const [index, width] of [240, 480, 720].entries()) {
      // Keyboard focus exposes controls even when the image itself is tiny.
      await evaluate('document.querySelector(".editor-image").focus()');
      await waitFor('document.querySelector(".editor-image").classList.contains("ProseMirror-selectednode")');
      await evaluate(`(() => { const select = document.querySelector('.editor-image .image-format-controls select'); select.value = '${width}'; select.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await waitFor('!document.querySelector(".top-save").disabled'); await evaluate('document.querySelector(".top-save").click()');
      await waitFor(`window.writes.length === ${index + 2} && !document.querySelector('.editor-navigation .back').disabled`);
      assert.equal(await evaluate('window.record.body'), [width, 137, 9600].map(formatted).join('\n\n') + '\n\nAfter');
      await evaluate('document.querySelector(".editor-navigation .back").click()');
      await waitFor('!!document.querySelector(".project-list button")');
      await evaluate('document.querySelector(".project-list button").click()');
      await waitFor(`document.querySelector('.editor-image img')?.naturalWidth > 0 && document.querySelector('.editor-image').style.width === '${width}px'`);
      assert.equal(await evaluate('document.querySelector(".editor-image .image-format-controls select").value'), String(width));
      assert.equal(await evaluate('document.querySelector(".editor-image img").alt'), 'Original alt');
      assert.equal(await evaluate('document.querySelector(".editor-image figcaption").textContent'), 'Original caption');
      assert.equal(await evaluate('document.querySelector(".editor-image").dataset.align'), 'right');
      await click('Preview', '.editor-mode-toggle');
      await waitFor('document.querySelector(".cms-preview img")?.naturalWidth > 0');
      assert.equal(await evaluate('document.querySelector(".cms-preview .preview-image").style.width'), `${width}px`);
      await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 740, deviceScaleFactor: 1, mobile: true });
      const layout = await evaluate(`(() => {
        const image = document.querySelector('.cms-preview img').getBoundingClientRect();
        return { width: image.width, ratio: image.width / image.height,
          containerWidth: document.querySelector('.cms-preview .tiptap').getBoundingClientRect().width,
          overflow: document.documentElement.scrollWidth > innerWidth };
      })()`);
      assert.ok(layout.width <= layout.containerWidth);
      assert.ok(Math.abs(layout.ratio - 1.6) < .02);
      assert.equal(layout.overflow, false);
      await click('Edit', '.editor-mode-toggle');
      assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'editing controls also fit on mobile');
      await send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
    }
  }, { initialSearch: '?area=posts&file=images.mdx', images: { 'original.png': png } });
});

for (const destination of ['different document', 'same document reopened', 'same editing session']) {
  test(`dismissed image upload cannot affect ${destination} or discard accepted pending images`, {
    skip: chrome ? false : 'Set CHROME_BIN to an installed Chrome/Chromium executable.', timeout: 45_000,
  }, async () => {
    const setup = fixture('Original body.').replace("createRoot(document.getElementById('root'))", `
const originalFetch = window.fetch;
window.otherRecord = { ...window.record, filename: 'other.mdx', title: 'Other document', body: 'Other body.', assets: [] };
window.fetch = async (url, options = {}) => {
  const path = new URL(String(url), location.origin).pathname.replace('/__mock-gateway', '');
  if (path === '/api/images' && options.method === 'POST') {
    const input = JSON.parse(options.body);
    if (input.filename === 'late.png') {
      await new Promise(resolve => { window.finishUpload = resolve; });
      window.uploadReturned = true;
    }
    return Response.json({ ...input, path: input.filename });
  }
  if (path === '/api/content/posts') return Response.json({ entries: ['images.mdx', 'other.mdx'].map(name => ({ name, path: 'src/content/docs/posts/' + name })) });
  if (path === '/api/content/posts/other.mdx') {
    if (options.method === 'PUT') {
      const fields = JSON.parse(options.body); window.writes.push(fields);
      window.otherRecord = { ...window.otherRecord, ...fields, sha: 'saved-other', commitSha: 'commit-other' };
    }
    return Response.json(window.otherRecord);
  }
  return originalFetch(url, options);
};
createRoot(document.getElementById('root'))`);
    await withEditorBrowser(setup, async ({ evaluate, waitFor, send }) => {
      const click = async (text, scope = 'document') => {
        await waitFor(`!![...${scope}.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === ${JSON.stringify(text)} && !button.disabled)`);
        await evaluate(`[...${scope}.querySelectorAll('button')].find(button => (button.getAttribute('aria-label') || button.textContent.trim()) === ${JSON.stringify(text)}).click()`);
      };
      const upload = async name => {
        await click('Image');
        await waitFor('!!document.querySelector(".image-picker input[type=file]") && !document.querySelector(".image-picker input[type=file]").disabled');
        await evaluate(`(() => { const input = document.querySelector('.image-picker input[type=file]'); const data = new DataTransfer(); data.items.add(new File([Uint8Array.from(atob('${png.toString('base64')}'), c => c.charCodeAt(0))], ${JSON.stringify(name)}, { type: 'image/png' })); input.files = data.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      };
      await waitFor('!!document.querySelector(".rich-editor .tiptap")');
      await upload('accepted.png');
      await waitFor(`[...document.querySelectorAll('.image-picker input')].some(input => input.value === '@images/accepted.png')`);
      await click('Cancel', 'document.querySelector(".image-picker")');
      // Cancel must retain an upload already accepted into this document's pending assets.
      await evaluate('document.querySelector("#document-edit input[required]").focus()');
      await send('Input.insertText', { text: 'Unsaved ' });
      await upload('late.png');
      await waitFor('typeof window.finishUpload === "function"');
      if (destination === 'same document reopened') await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
      else if (destination === 'same editing session') await click('Close image picker', 'document.querySelector(".image-picker")');
      else await click('Cancel', 'document.querySelector(".image-picker")');
      await waitFor('!document.querySelector(".image-picker")');
      if (destination !== 'same editing session') {
        await click('← Back to Blog Posts');
        await click('Leave editor', 'document.querySelector(".unsaved-changes-dialog")');
        const filename = destination === 'different document' ? 'other.mdx' : 'images.mdx';
        await waitFor('!!document.querySelector(".project-list button")');
        await evaluate(`[...document.querySelectorAll('.project-list button')].find(button => button.textContent.includes(${JSON.stringify(filename.replace('.mdx', ''))})).click()`);
        await waitFor('!!document.querySelector(".rich-editor .tiptap")');
        if (destination === 'same document reopened') {
          await click('Restore changes');
          await waitFor('document.querySelector(".message.success")?.textContent.includes("restored")');
        }
      }
      if (destination === 'different document') {
        await upload('current.png');
        await waitFor(`[...document.querySelectorAll('.image-picker input')].some(input => input.value === '@images/current.png')`);
        await click('Cancel', 'document.querySelector(".image-picker")');
      }
      const titleBefore = await evaluate('document.querySelector("#document-edit input[required]").value');
      await evaluate('window.finishUpload()');
      await waitFor('window.uploadReturned === true');
      // A subsequent browser task lets the fetch and React update continuations finish.
      await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
      assert.equal(await evaluate('!!document.querySelector(".image-picker")'), false);
      assert.equal(await evaluate('document.querySelector("#document-edit input[required]").value'), titleBefore);
      await waitFor('!document.querySelector(".top-save").disabled'); await evaluate('document.querySelector(".top-save").click()');
      await waitFor('window.writes.length === 1');
      assert.deepEqual(await evaluate('(window.writes[0].assets || []).map(asset => asset.path)'), destination === 'different document' ? ['current.png'] : ['accepted.png']);
      assert.equal(await evaluate('window.writes[0].title'), titleBefore);
      assert.equal(await evaluate('window.writes[0].body'), destination === 'different document' ? 'Other body.' : 'Original body.');
      if (destination !== 'different document') assert.ok(titleBefore.includes('Unsaved '));
    }, { initialSearch: '?area=posts&file=images.mdx', images: { 'accepted.png': png, 'late.png': png, 'current.png': png } });
  });
}
