// End-to-end smoke test (Playwright + Chromium).
//   python3 -m http.server 8765 &   then   node tests/e2e.js [outDir]
const { chromium } = require('playwright');
const path = require('path');
const out = process.argv[2] || path.join(__dirname, 'screens');
require('fs').mkdirSync(out, { recursive: true });
const URL = 'http://localhost:8765/index.html';

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => m.type() === 'error' && errors.push('console: ' + m.text()));
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.click('#btnDemo');
  await page.waitForSelector('#kpis .kpi');
  const kpis = await page.$$eval('#kpis .kpi', els => els.map(e => e.innerText.replace(/\n/g, ' | ')));
  console.log('KPIs:\n  ' + kpis.join('\n  '));
  await page.screenshot({ path: path.join(out, '1-dashboard.png'), fullPage: true });

  for (const [tab, file] of [['tri', '2-triangle'], ['fault', '3-dp-hcch'], ['sens', '4-sensitivity'], ['log', '5-welllog']]) {
    await page.click(`.tab[data-tab="${tab}"]`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(out, file + '.png'), fullPage: true });
  }
  // Allan diagram
  // Throw explorer: drag the hanging-wall column, use the slider, apply to the model
  await page.click('.tab[data-tab="tri"]'); await page.waitForTimeout(300);
  const tb = await page.locator('#cTri').boundingBox();
  const tg = await page.evaluate(() => FaultSealApp.state.hits.cTri.geom);
  const hx = tb.x + tg.cols.hw + tg.cols.uw / 2, hy = tb.y + tg.t + 250;
  await page.mouse.move(hx, hy); await page.mouse.down(); await page.mouse.move(hx, hy - 20, { steps: 4 }); await page.mouse.up();
  const txDrag = await page.evaluate(() => FaultSealApp.state.tx);
  if (!(txDrag < 60)) throw new Error('Dragging the HW column up should reduce the throw, got ' + txDrag);
  await page.evaluate(() => { const r = document.getElementById('txRange'); r.value = 30; r.dispatchEvent(new Event('input')); });
  await page.waitForTimeout(150);
  const stats = (await page.innerText('#txStats')).replace(/\n/g, ' | ');
  console.log('Explorer after drag:', txDrag, '| slider 30 m:', stats);
  if (!/30\.0 m/.test(stats)) throw new Error('Explorer read-out did not follow the slider');
  await page.screenshot({ path: path.join(out, '2i-throw-explorer.png') });
  await page.click('#txApply'); await page.waitForTimeout(300);
  const applied = await page.evaluate(() => FaultSealApp.state.result.params.throw);
  if (Math.abs(applied - 30) > 0.01) throw new Error('Apply to model failed: ' + applied);
  await page.click('#txReset');
  await page.fill('#throw', '60'); await page.fill('#maxThrow', ''); await page.click('#btnRun'); await page.waitForTimeout(300);
  console.log('Explorer apply OK; model throw restored to', await page.evaluate(() => FaultSealApp.state.result.params.throw));

  await page.click('.tab[data-tab="allan"]'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, '2c-allan-juxt.png'), fullPage: true });
  await page.selectOption('#alMode', 'leak'); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, '2d-allan-leak.png'), fullPage: true });
  await page.selectOption('#alMode', 'sgr'); await page.waitForTimeout(200);
  const ab = await page.locator('#cAllan').boundingBox();
  await page.mouse.move(ab.x + ab.width * 0.3, ab.y + ab.height * 0.5);
  console.log('Allan tooltip:', (await page.innerText('#tooltip')).replace(/\n/g, ' '));
  console.log('Allan info:', (await page.innerText('#allanInfo')).slice(0, 400));
  await page.selectOption('#alProfile', 'custom');
  await page.fill('#alCustom', '0, 5\n800, 40\n1500, 60\n2300, 35\n3000, 0');
  await page.dispatchEvent('#alCustom', 'change'); await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, '2e-allan-custom.png') });
  await page.selectOption('#alProfile', 'elliptical'); await page.waitForTimeout(800);
  await page.selectOption('#alMode', 'juxt');

  // 3-D block diagram
  await page.click('.tab[data-tab="block3d"]'); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, '2f-block3d.png') });
  const b3 = await page.locator('#c3d').boundingBox();
  await page.mouse.move(b3.x + b3.width * 0.45, b3.y + b3.height * 0.45); await page.mouse.down();
  await page.mouse.move(b3.x + b3.width * 0.55, b3.y + b3.height * 0.5, { steps: 4 }); await page.mouse.up();
  for (const m of ['sgr', 'leak', 'lith', 'juxt']) await page.selectOption('#b3Mode', m);
  await page.selectOption('#b3Throw', 'allan'); await page.waitForTimeout(300);
  await page.click('[data-view="fault"]'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, '2g-block3d-allan-face.png') });
  await page.mouse.move(b3.x + b3.width * 0.5, b3.y + b3.height * 0.6);
  console.log('3D tooltip:', (await page.innerText('#tooltip')).replace(/\n/g, ' ').slice(0, 160));
  await page.selectOption('#b3Throw', 'constant'); await page.click('[data-view="oblique"]');
  await page.click('.tab[data-tab="tri"]'); await page.selectOption('#triMode', 'juxt'); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, '2h-triangle-juxt.png') });
  await page.selectOption('#triMode', 'sgr');

  // hover tooltip on triangle
  await page.click('.tab[data-tab="tri"]');
  const box = await page.locator('#cTri').boundingBox();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45);
  console.log('Tooltip visible:', await page.isVisible('#tooltip'));
  // palette change
  for (const pal of ['leakseal', 'classes', 'cividis']) {
    await page.selectOption('#palette', pal);
    await page.waitForTimeout(100);
  }
  await page.selectOption('#palette', 'leakseal');
  await page.check('#ssOnly');
  await page.screenshot({ path: path.join(out, '2b-triangle-leakseal.png'), fullPage: true });
  await page.uncheck('#ssOnly');
  await page.selectOption('#palette', 'viridis');

  // report
  await page.click('.tab[data-tab="report"]');
  await page.fill('#notes', 'Demo run – synthetic data.');
  await page.click('#btnReport');
  await page.waitForTimeout(500);
  const frame = page.frameLocator('#reportFrame');
  const nImg = await frame.locator('img').count();
  const h2 = await frame.locator('h2').allInnerTexts();
  console.log('Report figures:', nImg, '| sections:', h2.join(' / '));
  const reportHTML = await page.evaluate(() => document.getElementById('reportFrame').srcdoc);
  require('fs').writeFileSync(path.join(out, 'demo_report.html'), reportHTML);
  const rp = await browser.newPage();
  await rp.setContent(reportHTML);
  await rp.pdf({ path: path.join(out, 'demo_report.pdf'), format: 'A4', printBackground: true });
  await rp.close();

  // units switch to ft/psi
  await page.selectOption('#depthUnit', 'ft');
  await page.waitForTimeout(300);
  await page.click('.tab[data-tab="dash"]');
  console.log('ft KPI:', await page.locator('#kpis .kpi').nth(3).innerText());
  await page.selectOption('#depthUnit', 'm');

  // LAS upload
  await page.setInputFiles('#fileWell', path.join(__dirname, '..', 'data', 'demo_well.las'));
  await page.waitForTimeout(600);
  console.log('Well status after LAS:', await page.innerText('#wellStatus'));

  // no contact case
  await page.uncheck('#hasContact');
  await page.click('#btnRun');
  await page.waitForTimeout(300);
  console.log('No-contact KPI:', await page.locator('#kpis .kpi').nth(3).innerText().then(s => s.replace(/\n/g, ' | ')));

  // mobile layout
  const ctx = await browser.newContext({ ...require('playwright').devices['Pixel 7'] });
  const m = await ctx.newPage();
  m.on('pageerror', e => errors.push('mobile pageerror: ' + e.message));
  await m.goto(URL + '?demo');
  await m.waitForSelector('#kpis .kpi');
  await m.screenshot({ path: path.join(out, '6-mobile-dashboard.png'), fullPage: false });
  await m.click('.tab[data-tab="tri"]'); await m.waitForTimeout(250);
  await m.screenshot({ path: path.join(out, '7-mobile-triangle.png') });
  await m.click('.tab[data-tab="allan"]'); await m.waitForTimeout(300);
  await m.screenshot({ path: path.join(out, '7b-mobile-allan.png') });
  await m.click('.tab[data-tab="block3d"]'); await m.waitForTimeout(400);
  await m.screenshot({ path: path.join(out, '7c-mobile-3d.png') });
  await m.click('#btnMenu'); await m.waitForTimeout(300);
  await m.screenshot({ path: path.join(out, '8-mobile-inputs.png') });
  const overflow = await m.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  console.log('Mobile horizontal overflow:', overflow);

  // carbonate demo + lithology
  await page.click('[data-demo="carbonate"]');
  await page.waitForTimeout(600);
  console.log('Lith status:', await page.innerText('#lithStatus'));
  await page.click('.tab[data-tab="log"]'); await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, '10-carb-log.png'), fullPage: true });
  await page.click('.tab[data-tab="dash"]'); await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(out, '11-carb-dashboard.png'), fullPage: true });
  await page.selectOption('#carbRule', 'tight'); await page.waitForTimeout(800);
  console.log('Tight-carb SS bar:', (await page.innerText('#juxtBars')).split('\n').slice(0, 3).join(' '));
  await page.click('.tab[data-tab="tri"]'); await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(out, '12-carb-triangle.png') });
  await page.click('.tab[data-tab="block3d"]'); await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(out, '13-carb-3d.png') });
  await page.click('.tab[data-tab="report"]'); await page.click('#btnReport'); await page.waitForTimeout(600);
  const carbHTML = await page.evaluate(() => document.getElementById('reportFrame').srcdoc);
  require('fs').writeFileSync(path.join(out, 'carbonate_report.html'), carbHTML);
  const rp2 = await browser.newPage(); await rp2.setContent(carbHTML);
  await rp2.pdf({ path: path.join(out, 'carbonate_report.pdf'), format: 'A4', printBackground: true }); await rp2.close();
  console.log('Carbonate report figures:', await page.frameLocator('#reportFrame').locator('img').count());

  // dark mode
  await page.click('#btnTheme');
  await page.click('.tab[data-tab="tri"]'); await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(out, '9-dark-triangle.png') });

  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No JS errors.');
  await browser.close();
  process.exit(errors.length ? 1 : 0);
})();
