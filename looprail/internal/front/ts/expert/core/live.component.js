'use strict';
const test = require('node:test');
const { live } = require('../../dom');
for (const scenario of ['records', 'state-history', 'core', 'keys', 'trail']) {
  test(scenario, () => live(scenario, async ({ document, tick }) => {
    for (let i = 0; i < 500; i++) {
      await tick(50);
      if (document.body.dataset.test === 'passed') return;
    }
    throw Error('scenario did not finish');
  }));
}
