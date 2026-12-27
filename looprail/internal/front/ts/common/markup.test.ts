// Tests of markup.ts: put replaces element markup and add inserts at each
// InsertPosition.
import * as assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { test } from 'node:test';
import { load } from '../load.ts';

interface JSDOMConstructor {
  new (html: string): { window: { document: Document } };
}

const modules = process.env.LOOPRAIL_PAGE_MODULES;
if (!modules) throw new Error('LOOPRAIL_PAGE_MODULES is required to run markup unit tests');
const require = createRequire(import.meta.url);
const { JSDOM } = require(path.join(modules, 'jsdom')) as { JSDOM: JSDOMConstructor };
const doc = new JSDOM('<!doctype html><html><body></body></html>').window.document;

const { put, add } = load('common/markup').markup;

test('put replaces an element’s children with the provided HTML', () => {
  const host = doc.createElement('div');
  put(host, '<span class="a">first</span>');
  assert.equal(host.children.length, 1);
  assert.equal(host.firstElementChild?.className, 'a');
  assert.equal(host.textContent, 'first');

  put(host, '<b>second</b><i>third</i>');
  assert.equal(host.children.length, 2);
  assert.equal(host.textContent, 'secondthird');

  put(host, '');
  assert.equal(host.childNodes.length, 0);
});

test('add inserts HTML relative to the element at beforebegin, afterbegin, beforeend, and afterend', () => {
  const wrap = doc.createElement('section');
  const mid = doc.createElement('div');
  mid.textContent = 'mid';
  wrap.appendChild(mid);

  add(mid, 'beforebegin', '<p class="before">B</p>');
  add(mid, 'afterbegin', '<span class="first">A</span>');
  add(mid, 'beforeend', '<span class="last">Z</span>');
  add(mid, 'afterend', '<p class="after">E</p>');

  assert.deepEqual(
    Array.from(wrap.children).map((c) => c.className || c.tagName),
    ['before', 'DIV', 'after'],
  );
  assert.equal(mid.textContent, 'AmidZ');
});
