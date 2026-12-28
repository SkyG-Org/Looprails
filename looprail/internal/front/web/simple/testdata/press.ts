// press.ts runs on the Simple page served beside the Expert page, and
// presses the entry of the selector of the views that window.simpleFixture
// names, which opens the Expert page at that view, where views.ts checks
// it.
looprailTest.installMockEventSource();
document.addEventListener('DOMContentLoaded', () => {
  window.setTimeout(() => {
    const to = simpleTest.need(simpleTest.fixture().to, 'to');
    looprailTest.$(`header.top .pageswitch a[data-to="${to}"]`).click();
  }, 50);
});
