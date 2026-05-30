import { chromium } from 'playwright';

const URL = process.env.URL || 'http://localhost:8011/';
(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m=>{ if(m.type()==='error') errors.push('CONSOLE: '+m.text()); });
  page.on('pageerror', e=>errors.push('PAGEERR: '+e.message));

  await page.goto(URL, { waitUntil:'load' });
  await page.waitForSelector('#screen-title.active', { timeout:8000 });
  console.log('✓ title screen visible');

  // howto navigation
  await page.click('[data-go="howto"]');
  await page.waitForSelector('#screen-howto.active');
  console.log('✓ howto screen');
  await page.click('[data-go="title"]');

  // start solo
  await page.click('[data-go="solo"]');
  await page.waitForSelector('#screen-solo.active');
  console.log('✓ solo setup screen');
  await page.click('#solo-start');

  // countdown should appear then disappear
  await page.waitForSelector('#countdown:not(.hidden)', { timeout:3000 });
  console.log('✓ countdown shown');
  await page.waitForTimeout(3500);

  const hudVisible = await page.isVisible('#hud');
  console.log('HUD visible:', hudVisible);

  // simulate several slingshot launches
  for(let i=0;i<6;i++){
    await page.mouse.move(195, 500);
    await page.mouse.down();
    await page.mouse.move(150+Math.random()*80, 560+Math.random()*50, { steps:5 });
    await page.mouse.up();
    await page.waitForTimeout(650);
  }
  console.log('✓ performed drag launches');

  // verify engine running & has entities, pickups system present
  const state = await page.evaluate(()=>{
    const g = window.__bumpaa?.game;
    return {
      t: g?.timeLeft,
      ents: g?.engine?.list().length,
      pickupsArr: Array.isArray(g?.engine?.pickups),
      arenaR: g?.engine?.arenaRadius,
      dashReadyFn: typeof g?.engine?.dashReady === 'function',
    };
  });
  console.log('state:', JSON.stringify(state));
  if(!state.dashReadyFn) errors.push('ASSERT: dashReady missing');
  if(!state.pickupsArr) errors.push('ASSERT: pickups array missing');
  if(!(state.ents>=2)) errors.push('ASSERT: entities missing');

  // let arena shrink logic run a touch (won't fully shrink but should be defined)
  await page.waitForTimeout(800);

  if(errors.length){ console.log('--- ERRORS ---'); errors.forEach(e=>console.log(e)); }
  else console.log('✓ no console/page errors, all asserts passed');

  await browser.close();
  process.exit(errors.length?1:0);
})().catch(e=>{ console.error('TEST FAILED:', e); process.exit(2); });
