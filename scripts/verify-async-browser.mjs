// ide#/async 浏览器验证：页面渲染 + console 错误收集 + 截图
import { chromium } from 'playwright-core';
import path from 'node:path';
import fs from 'node:fs';

const root = process.cwd();
const exe = path.join(root, 'node_modules/electron/dist/electron.exe');
const executablePath = fs.existsSync(exe) ? exe : undefined;

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 300));
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack ?? String(err)}`));

await page.goto('http://127.0.0.1:4173/packages/ide/ide.html#/async', { waitUntil: 'commit', timeout: 60000 });
await page.waitForTimeout(12000);

const rootHtmlLen = await page.evaluate(() => document.getElementById('root')?.innerHTML.length ?? 0);
const hasShell = await page.evaluate(() => ({
  menubar: !!document.querySelector('.ref-menubar'),
  body: !!document.querySelector('.ref-body'),
  shell: !!document.querySelector('.ref-shell'),
  welcome: !!document.querySelector('[class*=welcome]'),
  dataUiStyle: document.documentElement.getAttribute('data-ui-style'),
  colorScheme: document.documentElement.getAttribute('data-color-scheme'),
  asyncShell: typeof window.asyncShell === 'object',
}));
await page.screenshot({ path: 'output-async-verify.png', fullPage: false });

console.log(JSON.stringify({ rootHtmlLen, hasShell, errors: errors.slice(0, 15) }, null, 1));
await browser.close();
