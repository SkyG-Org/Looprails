import { test } from 'node:test';
import { fixtures, page } from '../../front/ts/dom.js';

for (const [name, html] of Object.entries(fixtures)) {
  const width = name === 'status-simple-switch.ts' ? 390 : 1440;
  test(name, () => page(html, async ({ document, tick }) => {
    for (let elapsed = 0; elapsed < 20000; elapsed += 50) {
      await tick(50);
      if (document.body.dataset.test === 'passed') return;
    }
    throw Error('the status page did not finish its checks');
  }, width));
}
