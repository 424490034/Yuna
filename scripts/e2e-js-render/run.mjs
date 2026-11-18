// info G8 真实 Electron 验收：JS 门兜底渲染、关闭截止、无孤儿窗口与无渲染租约残留
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { build } from 'esbuild';
import { _electron as electron } from 'playwright-core';

/** 等待条件成立 */
async function waitFor(check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) {
      return value;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

/** 启动一个永不响应的 HTTP 端点（验证渲染超时与关闭截止） */
async function startHangingServer() {
  const sockets = new Set();
  const server = http.createServer(() => {
    // info 故意不响应，触发客户端渲染超时
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/hang`,
    close: async () => {
      for (const socket of sockets) {
        socket.destroy();
      }
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** 主流程 */
async function main() {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-g8-'));
  const outFile = path.join(workDir, 'result.json');
  const entryPoints = {
    jsRenderHost: path.resolve('src/main/utils/ai/tools/websearch/jsRenderHost.ts'),
    jsFallbackCore: path.resolve('src/main/utils/ai/tools/websearch/jsFallbackCore.ts'),
    jsRenderLeaseCore: path.resolve('src/main/utils/ai/tools/websearch/jsRenderLeaseCore.ts'),
  };
  for (const [name, entryPoint] of Object.entries(entryPoints)) {
    await build({
      entryPoints: [entryPoint],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node20',
      outfile: path.join(workDir, `${name}.cjs`),
      external: ['electron'],
      logLevel: 'silent',
    });
  }
  const gateHtml = [
    '<!doctype html><html><head><title>gate</title></head><body>',
    '<div id="app">STATIC-WALL</div>',
    '<script>document.getElementById("app").textContent = "JS-RENDERED";</script>',
    '</body></html>',
  ].join('');
  const gateUrl = `data:text/html;charset=utf-8,${encodeURIComponent(gateHtml)}`;
  const hanging = await startHangingServer();
  const mainSource = `
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { renderHtmlWithBrowser, getActiveRenderCount } = require(path.join(__dirname, 'jsRenderHost.cjs'));
const { fetchHtmlWithJsFallback } = require(path.join(__dirname, 'jsFallbackCore.cjs'));
const { getOrphanedRenderLeaseCount } = require(path.join(__dirname, 'jsRenderLeaseCore.cjs'));
const outFile = process.env.G8_OUT;
const gateUrl = process.env.G8_GATE_URL;
const hangUrl = process.env.G8_HANG_URL;
async function run() {
  const gate = await fetchHtmlWithJsFallback({
    url: gateUrl,
    timeoutMs: 15000,
    fetchStatic: async () => ({ status: 403, html: 'enable javascript', url: gateUrl }),
    renderJs: renderHtmlWithBrowser,
  });
  const timeoutPage = await renderHtmlWithBrowser({ url: hangUrl, timeoutMs: 1200 });
  const result = {
    via: gate.via,
    gateHtml: gate.page.html,
    timeoutNull: timeoutPage === null,
    activeRenders: getActiveRenderCount(),
    orphaned: getOrphanedRenderLeaseCount(),
    windows: BrowserWindow.getAllWindows().length,
  };
  fs.writeFileSync(outFile, JSON.stringify(result));
  setTimeout(() => app.exit(0), 50);
}
app.whenReady().then(run).catch((error) => {
  fs.writeFileSync(outFile, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  setTimeout(() => app.exit(1), 50);
});
`;
  const mainFile = path.join(workDir, 'main.cjs');
  await fs.writeFile(mainFile, mainSource, 'utf8');
  const app = await electron.launch({
    args: [mainFile],
    env: {
      ...process.env,
      G8_OUT: outFile,
      G8_GATE_URL: gateUrl,
      G8_HANG_URL: hanging.url,
    },
  });
  try {
    const ready = await waitFor(async () => {
      try {
        await fs.access(outFile);
        return true;
      } catch {
        return false;
      }
    }, 45_000);
    if (!ready) {
      throw new Error('Electron 验收超时，未产出结果文件');
    }
    const result = JSON.parse(await fs.readFile(outFile, 'utf8'));
    const passed =
      result.via === 'js' &&
      typeof result.gateHtml === 'string' &&
      result.gateHtml.includes('JS-RENDERED') &&
      result.timeoutNull === true &&
      result.activeRenders === 0 &&
      result.orphaned === 0 &&
      result.windows === 0;
    console.log(`[g8] 结果: ${JSON.stringify(result)}`);
    console.log(passed ? '[g8] PASS' : '[g8] FAIL');
    process.exitCode = passed ? 0 : 1;
  } finally {
    await app.close().catch(() => undefined);
    await hanging.close();
    await fs.rm(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[g8] 失败: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
});
