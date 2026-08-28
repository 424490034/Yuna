// info E2E 诊断探针：attach 已运行调试实例，输出页面清单 / Edge 窗口 DOM / 设置存值
// 用法：tsx scripts/e2e-browser/probe.ts（需先 pnpm start:debug 且 ready.json 存在）
import * as fs from 'fs';
import * as path from 'path';
import { chromium } from 'playwright-core';

const READY_FILE = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug/ready.json');
const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf-8')) as {
  pid: number; cdpPort: number; servePort: number;
};

async function main(): Promise<void> {
  console.log('ready:', ready);

  // info 1. 设置存值校验
  const q = await fetch(`http://127.0.0.1:${ready.servePort}/api/edge/electron/settings/query`, { method: 'POST' });
  console.log('settings/query:', (await q.text()).slice(0, 500));

  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${ready.cdpPort}`);
  for (const ctx of browser.contexts()) {
    for (const p of ctx.pages()) {
      console.log('- page:', p.url());
    }
  }

  // info 2. Edge 窗口页诊断
  const edge = browser.contexts().flatMap((c) => c.pages())
    .find((p) => p.url().includes('hashRouter=edgeBrowserRoute'));
  if (!edge) {
    console.log('未找到 Edge 窗口页，尝试打开...');
    const host = browser.contexts().flatMap((c) => c.pages())[0];
    await host.evaluate(() => {
      const bridge = (window as unknown as { electron?: { edge?: { openWindow?: () => Promise<void> } } }).electron;
      return bridge?.edge?.openWindow?.() ?? null;
    }).catch((e) => console.log('openWindow 失败:', e));
    return;
  }

  // info SOP：首次加载偶发白屏，reload 恢复；最多重试 3 次
  for (let attempt = 1; attempt <= 3; attempt++) {
    const domInfo = await edge.evaluate(() => ({
      title: document.title,
      readyState: document.readyState,
      webviews: Array.from(document.querySelectorAll('webview')).map((w) => ({
        src: w.getAttribute('src'),
        propSrc: (w as unknown as { src?: string }).src,
      })),
      bodyLen: document.body.innerText.length,
      bodyText: document.body.innerText.slice(0, 300),
    }));
    console.log(`[attempt ${attempt}] edge DOM:`, JSON.stringify(domInfo, null, 2));
    if (domInfo.bodyLen > 0 && domInfo.webviews.length > 0) break;
    await edge.evaluate(() => location.reload()).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 6000));
  }
}

void main();
