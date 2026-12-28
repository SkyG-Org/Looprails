// The suite of the pages status --web serves: each fixture is a page it
// served with a check script of testdata in its head, which passes once it
// marks the body data-test="passed". statusComponents in
// statusweb_parity_test.go draws them.
import { test } from 'node:test';
import { fixtures, page } from '../../front/ts/dom.ts';

for (const [name, html] of Object.entries(fixtures)) {
  const width = name === 'status-simple-switch.ts' ? 390 : 1440;
  test(name, () =>
    page(
      html as string,
      async ({ document, tick }) => {
        for (let elapsed = 0; elapsed < 20000; elapsed += 50) {
          await tick(50);
          if (document.body.dataset.test === 'passed') return;
        }
        throw Error('the status page did not finish its checks');
      },
      width,
    ));
}
