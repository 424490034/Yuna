#!/usr/bin/env node
/**
 * T6.6 CDP 实机复验脚本（attach 模式）
 *
 * 前置：主窗口执行 `pnpm run start:debug`（ready.json），
 * IDE 窗口执行 `pnpm run start:debug:ide`（ready-ide.json）。
 *
 * 用法：node scripts/verify-cdp-t66.mjs         # 主窗口
 *       node scripts/verify-cdp-t66.mjs --ide   # IDE 窗口
 * 产物：node_modules/.cache/yuna-debug/t66-evidence[-ide].json
 *       node_modules/.cache/yuna-debug/t66-evidence[-ide].png
 */

import fs from 'node:fs';
import path from 'node:path';

// 就绪文件名与启动脚本对应：start:debug:ide 写 ready-ide.json
const MODE = process.argv.includes('--ide') ? 'ide' : 'main';
const READY_FILE = path.resolve(
  process.cwd(),
  'node_modules/.cache/yuna-debug',
  MODE === 'ide' ? 'ready-ide.json' : 'ready.json',
);
// 证据文件后缀
const EVIDENCE_SUFFIX = MODE === 'ide' ? '-ide' : '';
// 证据输出目录
const OUT_DIR = path.dirname(READY_FILE);
// 单次 CDP 调用超时（毫秒）
const CALL_TIMEOUT = 15000;

/** 读取就绪信息并校验关键字段 */
function readReady() {
  if (!fs.existsSync(READY_FILE)) {
    throw new Error(
      `未找到 ${READY_FILE}；请先执行 pnpm run start:debug 并等待应用就绪`,
    );
  }
  const ready = JSON.parse(fs.readFileSync(READY_FILE, 'utf-8'));
  if (!ready.cdpPort || !ready.servePort || !ready.pid) {
    throw new Error(`ready.json 字段不完整: ${JSON.stringify(ready)}`);
  }
  return ready;
}

/** 建立 CDP 客户端 */
async function connectCdp(port) {
  const resp = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(5000),
  });
  const targets = await resp.json();
  const page = targets.find((target) => target.type === 'page' && target.title !== 'DevTools');
  if (!page) {
    throw new Error(`未找到可调试页面: ${JSON.stringify(targets)}`);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`CDP 连接失败: ${page.webSocketDebuggerUrl}`));
  });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);
    if (waiter) {
      pending.delete(message.id);
      waiter(message);
    }
  };
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`CDP 调用超时: ${method}`));
      }, CALL_TIMEOUT);
      pending.set(id, (message) => {
        clearTimeout(timer);
        if (message.error) {
          reject(new Error(`CDP ${method} 失败: ${message.error.message}`));
          return;
        }
        resolve(message.result);
      });
      ws.send(JSON.stringify({ id, method, params }));
    });
  return { ws, page, targets, call };
}

/** 主流程：读取就绪、连接 CDP、采集标题与截图、落证据 */
async function main() {
  const ready = readReady();
  const { ws, page, targets, call } = await connectCdp(ready.cdpPort);
  try {
    const title = await call('Runtime.evaluate', {
      expression: 'document.title',
      returnByValue: true,
    });
    const bodyText = await call('Runtime.evaluate', { expression: 'document.body.innerText.slice(0, 500)', returnByValue: true });
    const bodyLength = await call('Runtime.evaluate', {
      expression: 'document.body.innerText.length',
      returnByValue: true,
    });
    // 截图尽力而为：窗口不可见时 captureScreenshot 可能挂起，不阻断证据落盘
    let shotPath = null;
    let screenshotError = null;
    try {
      await call('Page.enable');
      const shot = await call('Page.captureScreenshot', { format: 'png' });
      shotPath = path.join(OUT_DIR, `t66-evidence${EVIDENCE_SUFFIX}.png`);
      fs.writeFileSync(shotPath, Buffer.from(shot.data, 'base64'));
    } catch (error) {
      screenshotError = error instanceof Error ? error.message : String(error);
    }
    const evidence = {
      generatedAt: new Date().toISOString(),
      ready,
      page: { title: page.title, url: page.url },
      targets: targets.map((target) => ({ type: target.type, title: target.title, url: target.url })),
      runtime: {
        title: title.result?.value ?? null,
        bodyLength: bodyLength.result?.value ?? null,
        bodyText: bodyText.result?.value ?? null,
      },
      screenshot: shotPath,
      screenshotError,
    };
    const evidencePath = path.join(OUT_DIR, `t66-evidence${EVIDENCE_SUFFIX}.json`);
    fs.writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(
      JSON.stringify(
        { ok: true, evidencePath, screenshot: shotPath, screenshotError, runtime: evidence.runtime },
        null,
        2,
      ),
    );
  } finally {
    ws.close();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
  process.exit(1);
});
