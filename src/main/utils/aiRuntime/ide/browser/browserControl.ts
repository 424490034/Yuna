// info Async 独立浏览器控制命令中枢（移植自 Async browserController 命令协议段）
// info 职责：宿主/AI → 独立浏览器窗口渲染层的控制命令派发（webContents.send 推送）、
// info 命令回执（commandId → Promise 唤醒）、配置热更新转发（applyConfig）
// info 洋葱分层：本文件为服务层，路由层（nodeServer）与渲染层桥接均只依赖此处导出

import { randomUUID } from 'node:crypto';
import { getAsyncChildWindow, getAsyncWindowById } from '../../../routerWin/ide/asyncAppWindow';

/** 控制命令推送通道（渲染层 subscribeBrowserControl 监听） */
export const ASYNC_BROWSER_CONTROL_CHANNEL = 'async-shell:browserControl';

/** 浏览器配置形状（与渲染层 BrowserSidebarSettingsConfig 结构对齐的服务端子集） */
export type AsyncBrowserConfigLike = {
  userAgent?: string;
  acceptLanguage?: string;
  extraHeadersText?: string;
  blockTrackers?: boolean;
  proxyMode?: 'system' | 'direct' | 'custom';
  proxyRules?: string;
  proxyBypassRules?: string;
  fingerprint?: Record<string, unknown>;
};

/** 控制命令类型（与 AgentBrowserWindowSurface 的 BrowserControlPayload 对齐） */
export type AsyncBrowserControlCommand = {
  commandId: string;
  type:
    | 'navigate'
    | 'reload'
    | 'stop'
    | 'goBack'
    | 'goForward'
    | 'closeTab'
    | 'closeSidebar'
    | 'readPage'
    | 'screenshotPage'
    | 'clickElement'
    | 'inputText'
    | 'waitForSelector'
    | 'applyConfig';
  [key: string]: unknown;
};

/** 待回执命令条目 */
interface PendingCommand {
  resolve: (payload: { ok: boolean; result?: unknown; error?: string }) => void;
  timer: NodeJS.Timeout;
}

/** commandId → 待回执条目 */
const pendingCommands = new Map<string, PendingCommand>();

/** 命令回执默认超时 */
const COMMAND_TIMEOUT_MS = 20_000;

/** 按宿主解析存活的独立浏览器窗口 webContents（不存在返回 null） */
const resolveBrowserWindowWebContents = (hostKey: string) => {
  const win = getAsyncChildWindow(hostKey, 'browser');
  if (!win || win.isDestroyed()) {
    return null;
  }
  return win.webContents;
};

/**
 * 派发控制命令到独立浏览器窗口（不自动开窗）
 * @returns 窗口存在且已发送返回 true；否则 false
 */
export const dispatchBrowserControl = (
  hostKey: string,
  command: Omit<AsyncBrowserControlCommand, 'commandId'>,
): boolean => {
  const wc = resolveBrowserWindowWebContents(hostKey);
  if (!wc) {
    return false;
  }
  const payload = { ...command, commandId: randomUUID() } as AsyncBrowserControlCommand;
  wc.send(ASYNC_BROWSER_CONTROL_CHANNEL, payload);
  return true;
};

/**
 * 派发需要回执的控制命令并等待结果（独立浏览器窗口未开时返回失败）
 */
export const awaitBrowserCommandResult = (
  hostKey: string,
  command: Omit<AsyncBrowserControlCommand, 'commandId'>,
  timeoutMs = COMMAND_TIMEOUT_MS,
): Promise<{ ok: boolean; result?: unknown; error?: string }> =>
  new Promise((resolve) => {
    const wc = resolveBrowserWindowWebContents(hostKey);
    if (!wc) {
      resolve({ ok: false, error: 'browser-window-not-open' });
      return;
    }
    const commandId = randomUUID();
    const timer = setTimeout(() => {
      pendingCommands.delete(commandId);
      resolve({ ok: false, error: 'command-timeout' });
    }, timeoutMs);
    pendingCommands.set(commandId, { resolve, timer });
    wc.send(ASYNC_BROWSER_CONTROL_CHANNEL, { ...command, commandId });
  });

/**
 * 处理浏览器窗口渲染层的命令回执（browser:commandResult 通道）
 */
export const resolveBrowserCommandResult = (payload: {
  commandId?: unknown;
  ok?: unknown;
  result?: unknown;
  error?: unknown;
}): boolean => {
  const commandId = typeof payload?.commandId === 'string' ? payload.commandId : '';
  const pending = pendingCommands.get(commandId);
  if (!pending) {
    return false;
  }
  clearTimeout(pending.timer);
  pendingCommands.delete(commandId);
  if (payload.ok === true) {
    pending.resolve({ ok: true, result: payload.result });
  } else {
    pending.resolve({
      ok: false,
      error: typeof payload.error === 'string' ? payload.error : 'command-failed',
    });
  }
  return true;
};

/** 配置热更新：独立浏览器窗口已开时推送 applyConfig 命令（不自动开窗） */
export const sendApplyConfigToBrowserWindow = (
  hostKey: string,
  config: Partial<AsyncBrowserConfigLike>,
): boolean => dispatchBrowserControl(hostKey, { type: 'applyConfig', config });

/** 按宿主推送消息到宿主窗口渲染层（宿主存活时；宿主即 asyncWinId 对应窗口） */
export const sendToHostWindow = (hostKey: string, channel: string, payload: unknown): boolean => {
  const win = getAsyncWindowById(hostKey);
  if (!win) {
    return false;
  }
  win.webContents.send(channel, payload);
  return true;
};

/** 判定宿主窗口是否存活 */
export const isHostWindowAlive = (hostKey: string): boolean => !!getAsyncWindowById(hostKey);
