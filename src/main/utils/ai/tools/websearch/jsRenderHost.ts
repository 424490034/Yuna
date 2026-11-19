/**
 * JS 渲染宿主
 * 使用隐藏 BrowserWindow 渲染目标页并回传 HTML；渲染槽位全局串行，避免请求风暴
 */
import { randomUUID } from 'node:crypto';
import { BrowserWindow, session, type Session } from 'electron';
import type { JsRenderRequest, StaticPage } from './jsFallbackCore';
import {
  retryOrphanedRenderLeases,
  withRenderLease,
} from './jsRenderLeaseCore';

// 单次渲染上限（毫秒）
const MAX_RENDER_TIMEOUT_MS = 15_000;

// DOM 就绪后的静置时间（毫秒）
const RENDER_SETTLE_MS = 200;

// 页面关闭截止（毫秒；窗口销毁异常时不再拖住主流程）
const PAGE_CLOSE_TIMEOUT_MS = 5_000;

// 渲染并发上限（搜索页渲染较重，串行执行）
const MAX_CONCURRENT_RENDERS = 1;

// 当前活跃渲染数
let activeRenders = 0;

// 读取当前活跃渲染数（诊断与测试用）
export function getActiveRenderCount(): number {
  return activeRenders;
}

// 排队中的渲染槽位等待者
interface RenderWaiter {
  // 槽位可用回调
  resolve: () => void;
  // 排队超时回调
  reject: (error: Error) => void;
  // 排队超时定时器
  timer: NodeJS.Timeout;
  // 是否已结算（超时后不再分配槽位）
  settled: boolean;
}

// 等待渲染槽位的队列表
const renderWaiters: RenderWaiter[] = [];

// 获取渲染槽位（超过上限时排队，排队受截止约束）
async function acquireRenderSlot(deadline: number): Promise<() => void> {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) {
    await new Promise<void>((resolve, reject) => {
      const waiter: RenderWaiter = {
        resolve,
        reject,
        settled: false,
        timer: setTimeout(() => {
          waiter.settled = true;
          reject(new Error('JS 渲染排队超时'));
        }, Math.max(0, deadline - Date.now())),
      };
      renderWaiters.push(waiter);
    });
  }
  activeRenders += 1;
  // 释放回调（只允许调用一次）
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeRenders = Math.max(0, activeRenders - 1);
    for (;;) {
      const next = renderWaiters.shift();
      if (!next) return;
      if (next.settled) continue;
      next.settled = true;
      clearTimeout(next.timer);
      next.resolve();
      return;
    }
  };
}

// 读取页面 HTML（等待加载完成，超时或取消即失败）
function readPageHtml(win: BrowserWindow, request: JsRenderRequest): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    // 是否已结算
    let settled = false;
    // 静置定时器
    let settleTimer: NodeJS.Timeout | undefined;
    // 超时定时器
    const timer = setTimeout(() => finish(reject, new Error('JS 渲染超时')), request.timeoutMs);
    // 取消监听
    const onAbort = (): void => finish(reject, new Error('JS 渲染取消'));
    // 清理监听与定时器
    const cleanup = (): void => {
      clearTimeout(timer);
      if (settleTimer) clearTimeout(settleTimer);
      request.signal?.removeEventListener('abort', onAbort);
      win.webContents.removeAllListeners('did-finish-load');
      win.webContents.removeAllListeners('did-fail-load');
    };
    // 单次结算
    const finish = (handler: (value: string) => void, value: string | Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      handler(value as string);
    };
    request.signal?.addEventListener('abort', onAbort, { once: true });
    win.webContents.once('did-finish-load', () => {
      settleTimer = setTimeout(() => {
        if (win?.isDestroyed()) {
          finish(reject, new Error('JS 渲染窗口已关闭'));
          return;
        }
        void win.webContents
          .executeJavaScript('document.documentElement.outerHTML', true)
          .then((html: unknown) => finish(resolve, typeof html === 'string' ? html : ''))
          .catch((error: unknown) => finish(reject, error instanceof Error ? error : new Error(String(error))));
      }, RENDER_SETTLE_MS);
    });
    win.webContents.once('did-fail-load', (_event, code, description) => {
      finish(reject, new Error(`JS 渲染加载失败: ${code} ${description}`));
    });
    void win.webContents.loadURL(request.url).catch((error: unknown) => {
      finish(reject, error instanceof Error ? error : new Error(String(error)));
    });
  });
}

// 渲染单页（Electron 不可用或测试环境返回 null）
export async function renderHtmlWithBrowser(request: JsRenderRequest): Promise<StaticPage | null> {
  if (process.env.JEST_WORKER_ID) return null;
  const timeoutMs = Math.max(1_000, Math.min(request.timeoutMs, MAX_RENDER_TIMEOUT_MS));
  // info 排队与页面加载共享同一截止，渲染兜底不会拖住主轮
  const deadline = Date.now() + timeoutMs;
  // info 先回收历史孤儿页，避免隐藏窗口累积
  void retryOrphanedRenderLeases(PAGE_CLOSE_TIMEOUT_MS).catch(() => undefined);
  let release: (() => void) | undefined;
  const partition = `websearch-js-${randomUUID()}`;
  // 独立会话（无缓存，渲染结束即废弃）
  let isolatedSession: Session | undefined;
  // 隐藏渲染窗口
  let win: BrowserWindow | undefined;
  try {
    release = await acquireRenderSlot(deadline);
    // 会话不可用（无 Electron 运行环境）时直接降级
    if (!session) return null;
    isolatedSession = session.fromPartition(partition, { cache: false });
    win = new BrowserWindow({
      width: 1200,
      height: 800,
      show: false,
      webPreferences: {
        session: isolatedSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        devTools: false,
        backgroundThrottling: false,
      },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    const remaining = Math.max(1, deadline - Date.now());
    const html = await readPageHtml(win, { ...request, timeoutMs: remaining });
    return { status: 200, html, url: win.webContents.getURL() || request.url };
  } catch {
    return null;
  } finally {
    // info 关闭带截止并登记未确认关闭的页面，后续渲染重试回收
    if (win) {
      await withRenderLease(
        {
          target: {
            key: partition,
            close: () => {
              if (win && !win.isDestroyed()) win.destroy();
            },
          },
          closeTimeoutMs: PAGE_CLOSE_TIMEOUT_MS,
        },
        async () => undefined,
      ).catch(() => undefined);
    }
    if (isolatedSession) void isolatedSession.clearStorageData().catch(() => undefined);
    release?.();
  }
}
