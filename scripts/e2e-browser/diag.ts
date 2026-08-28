// info E2E 失败诊断：监听 Edge 窗口 reload 后的渲染层 console / API 请求 / webview 挂载状态
// 用法：tsx scripts/e2e-browser/diag.ts（需 pnpm start:debug 已就绪）
import * as fs from 'fs';
import * as path from 'path';
import { chromium } from 'playwright-core';

const READY_FILE = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug/ready.json');
const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf-8')) as { cdpPort: number };

async function main(): Promise<void> {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${ready.cdpPort}`);
  const edge = browser.contexts().flatMap((c) => c.pages())
    .find((p) => p.url().includes('hashRouter=edgeBrowserRoute'));
  if (!edge) throw new Error('未找到 Edge 窗口页');

  // info 收集 console 消息与请求
  const logs: string[] = [];
  const reqs: string[] = [];
  edge.on('console', (msg) => {
    const text = msg.text();
    if (text.includes('E2E-DIAG') || msg.type() === 'error') {
      logs.push(`[${msg.type()}] ${text.slice(0, 300)}`);
    }
  });
  edge.on('request', (req) => {
    if (req.url().includes(':') && !/\.(js|css|png|svg|woff)/.test(req.url())) {
      reqs.push(`${req.method()} ${req.url().slice(0, 140)}`);
    }
  });
  edge.on('requestfailed', (req) => {
    reqs.push(`FAILED ${req.method()} ${req.url().slice(0, 140)} :: ${req.failure()?.errorText}`);
  });

  // info 整页 reload 并观察 12 秒
  await edge.reload().catch(() => undefined);
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const snap = await edge
      .evaluate(() => {
        // info 深挖 webview 元素：属性表 / src 属性 / 可见性
        const detail = Array.from(document.querySelectorAll('webview')).map((w) => ({
          attrs: Array.from(w.attributes).map((a) => `${a.name}=${a.value.slice(0, 120)}`),
          srcProp: (w as unknown as { src?: string }).src ?? '(no-prop)',
          readyState: (w as unknown as { readyState?: string }).readyState,
          title: (() => {
            try {
              return (w as unknown as { getTitle?: () => string }).getTitle?.() ?? '';
            } catch {
              return '';
            }
          })(),
        }));
        return {
          webviews: Array.from(document.querySelectorAll('webview')).map((w) =>
            w.getAttribute('src'),
          ),
          detail,
          tabBars: Array.from(
            document.querySelectorAll('[class*="tab" i]'),
          )
            .map((e) => (e.textContent ?? '').trim().slice(0, 30))
            .filter(Boolean)
            .slice(0, 8),
          bodyLen: document.body.innerText.length,
        };
      })
      .catch(() => null);
    console.log(`[t+${(i + 1) * 2}s]`, JSON.stringify(snap));
  }

  console.log('--- API/其他请求 ---');
  const apiOnly = reqs.filter((r) => r.includes('/api'));
  (apiOnly.length ? apiOnly : reqs.slice(0, 5)).forEach((r) => console.log(r));
  console.log('--- E2E-DIAG / console error ---');
  logs.slice(-30).forEach((l) => console.log(l));
}

void main();
