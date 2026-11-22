// info 1 万任务虚拟窗口验收（真实 Electron 渲染；主进程拦截真实监控广播后注入 1 万条监控事件）
import path from 'node:path';
import type { Page } from 'playwright-core';
import {
  acceptInlineOnboarding,
  assertCheck,
  captureScreenshot,
  inspectorEval,
  openDownloadCenter,
  sleep,
  unlockDesktop,
} from './helpers';
import type { AcceptanceCheck } from './types';

// info 生成 1 万条监控任务的主进程注入脚本
function buildScaleSendScript(total: number): string {
  return `(() => {
    const electron = process.mainModule.require('electron');
    const tasks = Array.from({ length: ${total} }, (_, index) => {
      const name = 'scale-' + String(index).padStart(5, '0') + '.bin';
      return {
        gid: 'scale-' + index,
        name,
        status: 'waiting',
        totalLength: 1048576,
        completedLength: 0,
        downloadSpeed: 0,
        uploadSpeed: 0,
        connections: 0,
        dir: 'C:\\\\tmp\\\\scale',
        errorCode: '0',
        errorMessage: '',
        isBitTorrent: false,
        seeder: false,
        numSeeders: 0,
        uris: ['http://127.0.0.1:9/' + name],
        createdAt: Date.now() - index * 1000,
      };
    });
    const payload = { type: 'task-updated', data: tasks };
    for (const win of electron.BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.__e2eOriginalSend('aria2-monitor-event', payload);
      }
    }
    return JSON.stringify({ ok: true, total: tasks.length });
  })()`;
}

// info 拦截主进程真实监控广播（保留原始 send 供测试注入）
const PATCH_SEND_SCRIPT =
  "(() => { const electron = process.mainModule.require('electron'); for (const win of electron.BrowserWindow.getAllWindows()) { const wc = win.webContents; if (!wc.__e2eOriginalSend) { wc.__e2eOriginalSend = wc.send.bind(wc); wc.send = function (channel, ...args) { if (channel === 'aria2-monitor-event') return; return wc.__e2eOriginalSend(channel, ...args); }; } } return JSON.stringify({ ok: true }); })()";

// info 恢复主进程真实监控广播
const RESTORE_SEND_SCRIPT =
  "(() => { const electron = process.mainModule.require('electron'); for (const win of electron.BrowserWindow.getAllWindows()) { const wc = win.webContents; if (wc.__e2eOriginalSend) { wc.send = wc.__e2eOriginalSend; delete wc.__e2eOriginalSend; } } return JSON.stringify({ ok: true }); })()";

// info 执行 1 万任务规模验收
export async function runDesktopScalePhase(
  page: Page,
  inspectPort: number,
  artifactsDir: string,
  checks: AcceptanceCheck[],
): Promise<void> {
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(4000);
  await unlockDesktop(page);
  await openDownloadCenter(page);
  await acceptInlineOnboarding(page);
  await page.waitForTimeout(1200);
  const loadingText = await page.evaluate(
    () => (document.querySelector('#downloadFlatApp') as HTMLElement | null)?.innerText ?? '',
  );
  await captureScreenshot(page, path.join(artifactsDir, 'center-loading-10k.png'));

  const total = 10_000;
  await inspectorEval(inspectPort, PATCH_SEND_SCRIPT);
  try {
    const injected = await inspectorEval(
      inspectPort,
      buildScaleSendScript(total),
    );
    assertCheck(
      checks,
      '主进程监控事件注入 1 万任务',
      Boolean((injected as { ok?: boolean } | null)?.ok),
      JSON.stringify(injected),
    );
    await page.waitForFunction(
      () => {
        const virtual = document.querySelector('#downloadFlatApp [data-virtual-total]');
        return virtual && Number(virtual.getAttribute('data-virtual-total')) >= 9000;
      },
      null,
      { timeout: 60_000 },
    );
    await page.waitForTimeout(800);
    const metrics = await page.evaluate(async () => {
      const virtual = document.querySelector(
        '#downloadFlatApp [data-virtual-total]',
      ) as HTMLDivElement | null;
      if (!virtual) {
        throw new Error('虚拟列表容器缺失');
      }
      const base = {
        total: Number(virtual.getAttribute('data-virtual-total')),
        start: Number(virtual.getAttribute('data-virtual-start')),
        end: Number(virtual.getAttribute('data-virtual-end')),
        domRows: virtual.querySelectorAll('[data-downloads-row]').length,
        scrollHeight: virtual.scrollHeight,
        clientHeight: virtual.clientHeight,
      };
      const scrollStart = performance.now();
      virtual.scrollTop = virtual.scrollHeight / 2;
      virtual.dispatchEvent(new Event('scroll', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 300));
      const scrolled = {
        start: Number(virtual.getAttribute('data-virtual-start')),
        end: Number(virtual.getAttribute('data-virtual-end')),
        domRows: virtual.querySelectorAll('[data-downloads-row]').length,
        scrollTop: virtual.scrollTop,
        ms: Math.round(performance.now() - scrollStart),
      };
      const search = document.querySelector(
        '#downloadFlatApp input[placeholder="搜索下载任务"]',
      ) as HTMLInputElement | null;
      const filterStart = performance.now();
      if (search) {
        search.focus();
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value',
        )?.set;
        setter?.call(search, 'scale-00001');
        search.dispatchEvent(new Event('input', { bubbles: true }));
      }
      await new Promise((resolve) => setTimeout(resolve, 900));
      const filtered = {
        total: Number(virtual.getAttribute('data-virtual-total')),
        start: Number(virtual.getAttribute('data-virtual-start')),
        end: Number(virtual.getAttribute('data-virtual-end')),
        ms: Math.round(performance.now() - filterStart),
      };
      return {
        base,
        scrolled,
        filtered,
        heapBytes:
          (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
            ?.usedJSHeapSize ?? null,
      };
    });
    const scaleShot = await captureScreenshot(
      page,
      path.join(artifactsDir, 'center-10k.png'),
    );
    assertCheck(
      checks,
      'DC-MIG-102 1 万任务虚拟窗口',
      metrics.base.total === total &&
        metrics.base.domRows < 60 &&
        metrics.scrolled.domRows < 60 &&
        metrics.scrolled.start > 4000 &&
        scaleShot.channelMeans.some((mean) => mean > 0),
      JSON.stringify(metrics),
      [scaleShot.file],
    );
    assertCheck(
      checks,
      'DC-MIG-102 1 万任务筛选定位',
      metrics.filtered.total <= 2 && metrics.filtered.ms < 5000,
      JSON.stringify(metrics.filtered),
    );
    assertCheck(
      checks,
      'DC-MIG-102 大数据滚动与内存基线',
      metrics.scrolled.ms < 1000 &&
        (metrics.heapBytes === null || metrics.heapBytes < 2 * 1024 * 1024 * 1024),
      JSON.stringify({ scrollMs: metrics.scrolled.ms, heapBytes: metrics.heapBytes }),
    );
    assertCheck(
      checks,
      '初始列表响应后界面非空白（未单独隔离骨架态）',
      loadingText.length > 0,
      loadingText.replace(/\s+/g, ' ').slice(0, 500),
      [path.join(artifactsDir, 'center-loading-10k.png')],
    );
  } finally {
    await inspectorEval(inspectPort, RESTORE_SEND_SCRIPT);
  }
}
