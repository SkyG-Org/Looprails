// design.ts puts the looprail of the page's
// <meta name="looprail-test-design"> on window.testDesign, which render's
// live-prelude.ts, run after it, hands the Expert page's scripts first.
{
  const m = document.querySelector<HTMLMetaElement>('meta[name="looprail-test-design"]');
  if (m) window.testDesign = JSON.parse(m.content) as unknown;
}
