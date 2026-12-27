// views-press.ts clicks Setup or State in the Simple page's view selector so
// the frame navigates to the Expert page at that view.
(() => {
  looprailTest.installMockEventSource();
  document.addEventListener('DOMContentLoaded', () => {
    const { to } = looprailSimpleTest.readData<{ to: string }>();
    window.setTimeout(() => {
      looprailTest.$(`header.top .pageswitch a[data-to="${to}"]`).click();
    }, 50);
  });
})();
