// update-swaps.ts verifies that a live SSE update from the server swaps in
// the changed part and updates the document title.
looprailTest.runCheck(async () => {
  const { $, until } = looprailTest;
  const now = $('[data-part="now"]');
  await until(
    () => now.textContent === 'swapped in' && document.title === 'Needs you · demo',
    'the part swapped in and title updated',
  );
  looprailTest.check(document.title === 'Needs you · demo', `title ${document.title}`);
  looprailTest.check(now.textContent === 'swapped in', 'the part was not swapped in');
});
