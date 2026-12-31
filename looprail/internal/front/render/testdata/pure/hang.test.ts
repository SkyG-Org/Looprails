// A test that never ends: it waits on a timer that keeps the process up.
import { test } from 'node:test';

test('never ends', async () => {
  await new Promise(() => {
    setInterval(() => {}, 1000);
  });
});
