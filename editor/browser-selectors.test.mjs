import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { parseHTML } from 'linkedom';
import { namedButton, namedLink, namedField } from './browserSelectors.mjs';

test('named controls survive unrelated controls inserted before them or fields reordered', () => {
  const { document } = parseHTML(`<html><body><section id="publication"><a href="/source">View this file in GitHub</a><a href="/pr">Publication request #12 on GitHub</a><button>Cancel publishing</button><button>Refresh status</button></section><form id="dialog"><label>Description<textarea>Original description</textarea></label><label class="link-address-field"><span class="field-label">URL<strong class="required-marker"> Required</strong></span><input value="/maps"><span>Website addresses get https:// automatically.</span></label><label><span class="field-label">Title<strong class="required-marker"> Required</strong></span><input value="Map collections"></label></form></body></html>`);
  const evaluate = expression => runInNewContext(expression, { document });
  assert.equal(evaluate(namedLink('Publication request #12 on GitHub')).getAttribute('href'), '/pr');
  assert.equal(evaluate(namedButton('Refresh status')).textContent, 'Refresh status');
  assert.equal(evaluate(namedField('URL')).value, '/maps');
  assert.equal(evaluate(namedField('Title')).value, 'Map collections');
  assert.equal(evaluate(namedField('Description')).textContent, 'Original description');
  assert.equal(evaluate(namedLink('Missing')), null);
});

test('explicit labels and accessible names work; duplicate names require scoping', () => {
  const { document } = parseHTML('<html><body><label for="search">Search</label><input id="search"><button aria-label="Close dialog">×</button><span id="refresh-name">Refresh status</span><button aria-labelledby="refresh-name">↻</button><section id="first"><button>Save</button></section><section id="second"><button>Save</button></section></body></html>');
  const evaluate = expression => runInNewContext(expression, { document });
  assert.equal(evaluate(namedField('Search')).id, 'search');
  assert.equal(evaluate(namedButton('Close dialog')).textContent, '×');
  assert.equal(evaluate(namedButton('Refresh status')).textContent, '↻');
  assert.throws(() => evaluate(namedButton('Save')), /Multiple button controls/);
  assert.equal(evaluate(namedButton('Save', 'document.querySelector("#second")')).parentElement.id, 'second');
});
