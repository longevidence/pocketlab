// Render the Lab robot directly from the same pen strokes as the room.
const { chromium } = require('playwright');
const fs = require('node:fs');
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const path of ['models.js', 'sketch.js']) await page.addScriptTag({path});
    for (const size of [180, 192, 512, 'maskable']) {
      const png = await page.evaluate(size => {
        const canvas = document.createElement('canvas');
        const n = canvas.width = canvas.height = Number(size) || 512;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#b6efd6';
        ctx.fillRect(0, 0, n, n);
        ctx.translate(n / 2, n / 2);
        const scale = n / (size === 'maskable' ? 43 : 32);
        ctx.scale(scale, scale);
        drawSketchRobot(ctx, 0, 0, 29, 0, 'stand');
        return canvas.toDataURL().split(',')[1];
      }, size);
      fs.writeFileSync('lab-' + size + '.png', Buffer.from(png, 'base64'));
    }
  } finally { await browser.close(); }
})();
