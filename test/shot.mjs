import pw from '/opt/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright/index.js';
const { chromium } = pw;
const URL = process.env.URL || 'http://localhost:8011/';
(async()=>{
  const browser = await chromium.launch({ args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const ctx = await browser.newContext({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, deviceScaleFactor:2 });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil:'load' });
  await page.waitForSelector('#screen-title.active');
  await page.waitForTimeout(800);
  await page.screenshot({ path:'test/shot-title.png' });

  await page.click('[data-go="solo"]');
  await page.waitForTimeout(400);
  await page.screenshot({ path:'test/shot-solo.png' });

  await page.click('#solo-start');
  await page.waitForTimeout(1200);
  // do a drag to show aim
  await page.mouse.move(195, 520);
  await page.mouse.down();
  await page.mouse.move(150, 600, {steps:4});
  await page.waitForTimeout(300);
  await page.screenshot({ path:'test/shot-game-aim.png' });
  await page.mouse.up();
  await page.waitForTimeout(1500);
  await page.screenshot({ path:'test/shot-game.png' });

  await browser.close();
  console.log('shots done');
})();
