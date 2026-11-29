import React from 'react';
import { createRoot } from 'react-dom/client';
import ProjectEditor from '../src/components/editor/ProjectEditor.tsx';
import '../src/components/editor/editor.css';
window.record = { filename: 'blocks.mdx', title: 'Blocks', description: '', body: "First paragraph.\n\nSecond paragraph.", content: '', sha: 'loaded', draft: true, date: '2026-10-24', authors: [], tags: [], cover: null };
window.writes = [];
window.fetch = async (url, options = {}) => {
  const path = new URL(String(url), location.origin).pathname;
  if (path === '/api/session') return Response.json({ authenticated: true, login: 'tester' });
  if (path === '/api/content/posts') return Response.json({ branch: 'custom-cms', entries: [{ name: 'blocks.mdx', path: 'src/content/docs/posts/blocks.mdx', sha: 'loaded', draft: true, visibilityKnown: true }] });
  if (path === '/api/content/posts/blocks.mdx') {
    if (options.method === 'PUT') { window.writes.push(JSON.parse(options.body)); window.record = { ...window.record, ...window.writes.at(-1), sha: 'saved' }; }
    return Response.json(window.record);
  }
  throw new Error('Unexpected API: ' + path);
};
createRoot(document.getElementById('root')).render(React.createElement(ProjectEditor));