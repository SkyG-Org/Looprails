// dom.ts's harness itself: each page is a window of its own, with its own
// fake clock and a blocked network, which runs the page's inline classic
// scripts in order, refuses an external one and fails on a page error.
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ComponentWindow, page } from '../../dom.ts';

// Counted is the window of the pages below, with what their scripts set.
type Counted = ComponentWindow & { count?: number; tag?: string };

test('classic scripts share only their own window and clock', async () => {
  let previous: Counted | undefined;
  for (let i = 0; i < 2; i++) {
    await page(
      `<button></button>
      <script>const button = document.querySelector('button'); window.count = (window.count || 0) + 1;</script>
      <script>button.onclick = () => setTimeout(() => count++, 100);</script>`,
      async ({ w, document, tick }) => {
        const counted: Counted = w;
        assert.notEqual(counted, previous);
        previous = counted;
        const button = document.querySelector('button');
        assert.ok(button instanceof w.HTMLButtonElement);
        button.click();
        await tick(99);
        assert.equal(counted.count, 1);
        await tick(1);
        assert.equal(counted.count, 2);
        assert.throws(() => w.fetch('/'), /unexpected network/);
        assert.throws(() => new w.XMLHttpRequest(), /unexpected network/);
        assert.throws(() => new w.WebSocket('ws://page.invalid/'), /unexpected network/);
      },
    );
    assert.equal(previous?.document, undefined);
  }
  await assert.rejects(
    page('<script src="x.js"></script>', () => {}),
    /external script/,
  );
  await assert.rejects(
    page('<script>throw Error("startup")</script>', () => {}),
    /startup/,
  );
  await assert.rejects(
    page('<script>addEventListener("load", () => { throw Error("listener"); })</script>', () => {}),
    /listener/,
  );
  await page(
    '<!doctype html><html><head><style>body{color:red}</style><script>window.tag = "<style>keep</style>";</script></head><body></body></html>',
    ({ w, document }) => {
      const tagged: Counted = w;
      assert.equal(document.querySelector('style'), null);
      assert.equal(tagged.tag, '<style>keep</style>');
    },
  );
});
