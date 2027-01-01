// looks.ts takes four looks in one load and checks each: the viewport, the
// colour scheme and the motion, and that the CSS follows them at once: an
// element whose width and colour its media queries set. It sets no timer
// of its own between them.
let resized = 0;
let schemes = 0;
let observed = 0;
addEventListener('resize', () => resized++);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => schemes++);
new ResizeObserver(() => observed++).observe(document.documentElement);
looprailTest.runCheck(async () => {
  const style = document.createElement('style');
  style.textContent = `#probe { width: 10px; color: rgb(0, 0, 0) }
    @media (min-width: 1000px) { #probe { width: 20px } }
    @media (prefers-color-scheme: dark) { #probe { color: rgb(255, 255, 255) } }`;
  document.head.append(style);
  const probe = document.createElement('div');
  probe.id = 'probe';
  document.body.append(probe);
  const { look } = looprailTest;
  const looks: looprailTest.Look[] = [
    { width: 390, height: 844 },
    { width: 1440, height: 1000, dark: true },
    { width: 320, height: 568, still: true },
    { width: 1200, height: 900, dark: true, still: true },
  ];
  let dark = false;
  for (const l of looks) {
    const [r, c, o] = [resized, schemes, observed];
    await look(l);
    const what = `${l.width}x${l.height}`;
    looprailTest.check(innerWidth === l.width && innerHeight === l.height, `${what}: the viewport is ${innerWidth}x${innerHeight}`);
    looprailTest.check(matchMedia('(prefers-color-scheme: dark)').matches === !!l.dark, `${what}: the colour scheme is not dark: ${!!l.dark}`);
    looprailTest.check(matchMedia('(prefers-reduced-motion: reduce)').matches === !!l.still, `${what}: reduced motion is not ${!!l.still}`);
    looprailTest.check(resized > r && observed > o, `${what}: the page heard ${resized - r} resizes and observed ${observed - o}`);
    looprailTest.check((schemes > c) === (dark !== !!l.dark), `${what}: the page heard ${schemes - c} changes of the colour scheme`);
    dark = !!l.dark;
    const width = probe.getBoundingClientRect().width;
    looprailTest.check(width === (l.width >= 1000 ? 20 : 10), `${what}: the CSS drew the probe ${width}px wide`);
    const color = getComputedStyle(probe).color;
    looprailTest.check(color === (l.dark ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)'), `${what}: the CSS coloured the probe ${color}`);
    const before = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 0));
    looprailTest.check(performance.now() - before < 500, `${what}: a timeout of 0 took ${performance.now() - before}ms`);
  }
});
