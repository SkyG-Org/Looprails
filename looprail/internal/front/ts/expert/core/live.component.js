'use strict';
const test = require('node:test');
const { live } = require('../../dom');
for (const scenario of ['records', 'state-history', 'core', 'keys', 'trail']) {
  const widths = ['keys', 'trail'].includes(scenario) ? [390, 1440] : [1440];
  for (const width of widths) test(scenario + ' at ' + width, () => live(scenario, async ({ document, tick }) => {
    for (let i = 0; i < 500; i++) {
      await tick(50);
      if (document.body.dataset.test === 'passed') return;
    }
    throw Error('scenario did not finish');
  }, width));
}
