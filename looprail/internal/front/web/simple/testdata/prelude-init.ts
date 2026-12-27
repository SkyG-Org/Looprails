// Copies testDesign and testBriefs from #simple-check-data onto window before
// render's live-prelude.js runs.
(() => {
  const el = document.getElementById('simple-check-data');
  if (!el || !el.textContent) return;
  const data = JSON.parse(el.textContent) as {
    testDesign?: unknown;
    testBriefs?: Record<string, string>;
  };
  if (data.testDesign !== undefined) window.testDesign = data.testDesign;
  if (data.testBriefs !== undefined) window.testBriefs = data.testBriefs;
})();
