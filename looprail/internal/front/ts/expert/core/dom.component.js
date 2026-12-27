'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { page } = require('../../dom');

test('classic scripts share only their own window and clock', async () => {
  let previous;
  for (let i = 0; i < 2; i++) {
    await page(`<button></button>
      <script>const button = document.querySelector('button'); window.count = (window.count || 0) + 1;</script>
      <script>button.onclick = () => setTimeout(() => count++, 100);</script>`, async ({ w, document, tick }) => {
      assert.notEqual(w, previous);
      previous = w;
      const button = document.querySelector('button');
      assert.ok(button instanceof w.HTMLButtonElement);
      button.click();
      await tick(99);
      assert.equal(w.count, 1);
      await tick(1);
      assert.equal(w.count, 2);
      assert.throws(() => w.fetch('/'), /unexpected network/);
      assert.throws(() => new w.XMLHttpRequest(), /unexpected network/);
      assert.throws(() => new w.WebSocket('ws://page.invalid/'), /unexpected network/);
    });
    assert.equal(previous.document, undefined);
  }
  await assert.rejects(page('<script src="x.js"></script>', () => {}), /external script/);
  await assert.rejects(page('<script>throw Error("startup")</script>', () => {}), /startup/);
  await assert.rejects(page('<script>addEventListener("load", () => { throw Error("listener"); })</script>', () => {}), /listener/);
  await page('<!doctype html><html><head><style>body{color:red}</style><script>window.tag = "<style>keep</style>";</script></head><body></body></html>', ({ w, document }) => {
    assert.equal(document.querySelector('style'), null);
    assert.equal(w.tag, '<style>keep</style>');
  });
});
