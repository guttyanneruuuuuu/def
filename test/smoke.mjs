import pw from '/opt/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.js';
const { chromium } = pw;

const URL = process.env.URL || 'http://localhost:8011/';
(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m=>{ if(m.type()==='error') errors.push('CONSOLE: '+m.text()); });
  page.on('pageerror', e=>errors.push('PAGEERR: '+e.message));

  await page.goto(URL, { waitUntil:'load' });
  await page.waitForSelector('#screen-title.active', { timeout:8000 });
  console.log('✓ title screen visible');

  // start solo
  await page.click('[data-go="solo"]');
  await page.waitForSelector('#screen-solo.active');
  console.log('✓ solo setup screen');
  await page.click('#solo-start');
  await page.waitForTimeout(1500);

  // HUD should be visible
  const hudVisible = await page.isVisible('#hud');
  console.log('HUD visible:', hudVisible);

  // simulate a drag (slingshot) in center
  await page.mouse.move(195, 500);
  await page.mouse.down();
  await page.mouse.move(160, 560, { steps:5 });
  await page.mouse.move(120, 600, { steps:5 });
  await page.mouse.up();
  console.log('✓ performed drag launch');

  await page.waitForTimeout(2000);

  // check game running via window debug
  const t = await page.evaluate(()=> window.__bumpaa?.game?.timeLeft);
  console.log('timeLeft after ~3.5s:', t);

  const entCount = await page.evaluate(()=> window.__bumpaa?.game?.engine?.list().length);
  console.log('entities:', entCount);

  await page.waitForTimeout(1000);
  if(errors.length){ console.log('--- ERRORS ---'); errors.forEach(e=>console.log(e)); }
  else console.log('✓ no console/page errors');

  await browser.close();
  process.exit(errors.length?1:0);
})().catch(e=>{ console.error('TEST FAILED:', e); process.exit(2); });
