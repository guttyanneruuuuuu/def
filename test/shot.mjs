import { chromium } from 'playwright';
const URL = process.env.URL || 'http://localhost:8011/';
(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:2 });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil:'load' });
  await page.waitForSelector('#screen-title.active');
  await page.waitForTimeout(1000);
  await page.screenshot({ path:'test/shot-title.png' });

  await page.click('[data-go="howto"]');
  await page.waitForTimeout(500);
  await page.screenshot({ path:'test/shot-howto.png' });
  await page.click('[data-go="title"]');
  await page.waitForTimeout(300);

  await page.click('[data-go="solo"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path:'test/shot-solo.png' });

  await page.click('#solo-start');
  // wait through countdown
  await page.waitForTimeout(1500);
  await page.screenshot({ path:'test/shot-countdown.png' });
  await page.waitForTimeout(2200);

  // perform a drag to show aim/trajectory
  await page.mouse.move(195, 540);
  await page.mouse.down();
  await page.mouse.move(150, 640, {steps:6});
  await page.waitForTimeout(350);
  await page.screenshot({ path:'test/shot-game-aim.png' });
  await page.mouse.up();
  await page.waitForTimeout(2000);
  await page.screenshot({ path:'test/shot-game.png' });

  // let a few seconds pass to capture action
  for(let i=0;i<5;i++){
    await page.mouse.move(195, 500);
    await page.mouse.down();
    await page.mouse.move(150+Math.random()*90, 560+Math.random()*60, {steps:4});
    await page.mouse.up();
    await page.waitForTimeout(700);
  }
  await page.screenshot({ path:'test/shot-game2.png' });

  await browser.close();
  console.log('shots done');
})().catch(e=>{ console.error('SHOT FAILED:', e); process.exit(2); });
