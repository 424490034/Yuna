// ide#/async 浏览器验证：页面渲染 + console 错误收集 + 截图
// 用法：node scripts/verify-async-browser.mjs [--surface terminal|browser]
import { chromium } from 'playwright-core';

const surfaceArg = process.argv.includes('--surface') ? process.argv[process.argv.indexOf('--surface') + 1] : '';

const urlMap = {
  '': 'http://127.0.0.1:4173/packages/ide/ide.html#/async',
  terminal: 'http://127.0.0.1:4173/packages/ide/ide.html#/async?terminalWindow=1&startPage=1',
  browser: 'http://127.0.0.1:4173/packages/ide/ide.html#/async?browserWindow=1',
};
const url = urlMap[surfaceArg] ?? urlMap[''];

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text().slice(0, 300));
});
page.on('pageerror', (err) => errors.push(`pageerror: ${err.stack ?? String(err)}`));

await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
await page.waitForTimeout(12000);

const rootHtmlLen = await page.evaluate(() => document.getElementById('root')?.innerHTML.length ?? 0);
const hasShell = await page.evaluate(() => {
  const rootStyle = getComputedStyle(document.documentElement);
  return {
    menubar: !!document.querySelector('.ref-menubar'),
    body: !!document.querySelector('.ref-body'),
    shell: !!document.querySelector('.ref-shell'),
    welcome: !!document.querySelector('[class*=welcome]'),
    // 终端 surface 标志：xterm 容器 / 开始页 / 终端标题栏
    termRoot: !!document.querySelector('.xterm, [class*=terminal-start], [class*=term-start], [class*=terminal-window]'),
    // 浏览器 surface 标志：工具栏/地址栏/视口根节点
    browserRoot: !!document.querySelector('[class*=browser-window], [class*=browser-toolbar], [class*=browser-tab], webview'),
    dataUiStyle: document.documentElement.getAttribute('data-ui-style'),
    colorScheme: document.documentElement.getAttribute('data-color-scheme'),
    asyncShell: typeof window.asyncShell === 'object',
    // 主题 CSS 变量生效检查（tokens.css/index.css 引入后应有值）
    cssVarBg0: rootStyle.getPropertyValue('--void-bg-0').trim(),
    cssVarAccent: rootStyle.getPropertyValue('--void-accent').trim(),
  };
});
const screenshot = surfaceArg ? `output-async-verify-${surfaceArg}.png` : 'output-async-verify.png';
await page.screenshot({ path: screenshot, fullPage: false });

console.log(JSON.stringify({ mode: surfaceArg || 'main', rootHtmlLen, hasShell, errors: errors.slice(0, 15) }, null, 1));
await browser.close();
