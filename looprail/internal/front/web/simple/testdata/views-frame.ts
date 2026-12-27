// views-frame.ts forwards the test result from the child iframe back to the
// host page watched by Chromium.
window.setInterval(() => {
  const frame = document.querySelector<HTMLIFrameElement>('iframe');
  const b = frame?.contentDocument?.body;
  if (b && b.dataset.failure) document.body.dataset.failure = b.dataset.failure;
  else if (b && b.dataset.test) document.body.dataset.test = b.dataset.test;
}, 20);
