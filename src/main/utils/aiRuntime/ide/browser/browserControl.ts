// info 独立浏览器控制命令中枢
// info 职责：宿主/AI → 独立浏览器窗口渲染层的控制命令派发（webContents.send 推送）、
// info 命令回执（commandId → Promise 唤醒）、配置热更新转发（applyConfig）
// info 洋葱分层：本文件为服务层，路由层（nodeServer）与渲染层桥接均只依赖此处导出

import { randomUUID } from 'node:crypto';
import type { BrowserWindow, WebContents } from 'electron';
import { getYunaChildWindow, getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  BrowserCommandPendingRegistry,
  createBrowserCommandError,
  createBrowserCommandSuccess,
  isBrowserQuickReadTimeout,
  resolveBrowserCommandDeadline,
  resolveBrowserCommandTimeout,
  type BrowserCommandResult,
  type BrowserCommandTimeoutInput,
} from './browserCommandPending';
import {
  QUICK_READ_FAIL_FAST_MS,
  QUICK_READ_PROBE_TIMEOUT_MS,
} from './browserReadBudget';
import {
  attachBrowserWindowCleanup,
  detachBrowserWindowIfIdle,
  disposeBrowserWindowBindings,
} from './browserCommandWindow';
import {
  probeTargetWebContents,
  resolveTargetWebContents,
} from './playwrightPageResolver';
import {
  executeBrowserSurfaceAction,
  type BrowserSurfaceActionInput,
  type BrowserSurfaceActionResult,
} from './browserSurfaceActions';
import {
  installBrowserDownloadTracker,
  resolveBrowserDownloadDir,
} from './browserDownloadTracker';

/** 控制命令推送通道（渲染层 subscribeBrowserControl 监听） */
export const YUNA_BROWSER_CONTROL_CHANNEL = 'yuna-shell:browserControl';

/** 浏览器配置形状（与渲染层 BrowserSidebarSettingsConfig 结构一致的服务端子集） */
export type YunaBrowserConfigLike = {
  userAgent?: string;
  acceptLanguage?: string;
  extraHeadersText?: string;
  blockTrackers?: boolean;
  proxyMode?: 'system' | 'direct' | 'custom';
  proxyRules?: string;
  proxyBypassRules?: string;
  fingerprint?: Record<string, unknown>;
};

/** 控制命令类型（与 AgentBrowserWindowSurface 的 BrowserControlPayload 一致） */
export type YunaBrowserControlCommand = {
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
    | 'applyConfig'
    | 'getActiveTab';
  [key: string]: unknown;
};

/** 待回执命令登记表 */
const pendingCommands = new BrowserCommandPendingRegistry();

/** 快速读命令：卡死页面探测失败后按 unresponsive 返回恢复指引 */
const QUICK_READ_COMMANDS = new Set(['readPage', 'screenshotPage']);

/** 导航/关闭命令：执行后解除对应窗口的无响应隔离 */
const RECOVERY_COMMANDS = new Set([
  'navigate',
  'reload',
  'goBack',
  'goForward',
  'stop',
  'closeTab',
  'closeSidebar',
]);

/** hostKey + tabId → 无响应恢复指引 */
const unresponsiveTargets = new Map<string, string>();

/** 生成隔离键（未指定 tabId 时按窗口级） */
function quarantineKey(hostKey: string, tabId?: string): string {
  return `${hostKey}\u0000${tabId ?? ''}`;
}

/** 读取命令中的 tabId */
function readCommandTabId(
  command: Omit<YunaBrowserControlCommand, 'commandId'>,
): string | undefined {
  const tabId = command.tabId;
  return typeof tabId === 'string' && tabId ? tabId : undefined;
}

/** 清理窗口级隔离（导航/关闭/销毁后调用） */
function clearHostQuarantine(hostKey: string): void {
  for (const key of [...unresponsiveTargets.keys()]) {
    if (key.startsWith(`${hostKey}\u0000`)) {
      unresponsiveTargets.delete(key);
    }
  }
}

/** 解析存活的独立浏览器窗口（不存在返回 null） */
const resolveBrowserWindow = (
  hostKey: string,
): { window: BrowserWindow; webContents: WebContents } | null => {
  const win = getYunaChildWindow(hostKey, 'browser');
  if (!win || win.isDestroyed()) {
    return null;
  }
  return { window: win, webContents: win.webContents };
};

/**
 * 派发控制命令到独立浏览器窗口（不自动开窗）
 * @returns 窗口存在且已发送返回 true；否则 false
 */
export const dispatchBrowserControl = (
  hostKey: string,
  command: Omit<YunaBrowserControlCommand, 'commandId'>,
): boolean => {
  const target = resolveBrowserWindow(hostKey);
  if (!target) {
    clearHostQuarantine(hostKey);
    return false;
  }
  // info 即发即忘的导航/刷新/关闭也要解除隔离，保证卡死页面可恢复
  if (RECOVERY_COMMANDS.has(String(command.type))) {
    clearHostQuarantine(hostKey);
  }
  const payload = { ...command, commandId: randomUUID() } as YunaBrowserControlCommand;
  try {
    target.webContents.send(YUNA_BROWSER_CONTROL_CHANNEL, payload);
    return true;
  } catch {
    return false;
  }
};

/**
 * 派发需要回执的控制命令并等待结果（独立浏览器窗口未开时返回失败）
 */
export const awaitBrowserCommandResult = (
  hostKey: string,
  command: Omit<YunaBrowserControlCommand, 'commandId'>,
  timeout?: BrowserCommandTimeoutInput,
): Promise<BrowserCommandResult> => {
  const target = resolveBrowserWindow(hostKey);
  if (!target) {
    clearHostQuarantine(hostKey);
    return Promise.resolve(createBrowserCommandError('no-window'));
  }
  attachBrowserWindowCleanup({ hostKey, target, pending: pendingCommands });

  const commandId = randomUUID();
  const commandType = String(command.type);
  const tabId = readCommandTabId(command);
  const isQuickRead = QUICK_READ_COMMANDS.has(commandType);
  const quickKey = quarantineKey(hostKey, tabId);
  if (RECOVERY_COMMANDS.has(commandType)) {
    // info 导航/刷新/关闭会替换页面渲染进程，是卡死页面的恢复路径
    clearHostQuarantine(hostKey);
  } else if (isQuickRead) {
    const blocked = unresponsiveTargets.get(quickKey);
    if (blocked) {
      return Promise.resolve(createBrowserCommandError('unresponsive', blocked));
    }
  }

  const deadlineAt = resolveBrowserCommandDeadline(timeout);
  let quickReadTimer: ReturnType<typeof setTimeout> | undefined;
  const resultPromise = new Promise<BrowserCommandResult>((resolve) => {
    pendingCommands.register({
      hostKey,
      commandId,
      timeoutMs: resolveBrowserCommandTimeout(timeout),
      ...(deadlineAt !== undefined ? { deadlineAt } : {}),
      quickRead: isBrowserQuickReadTimeout(timeout),
      resolve,
    });
    try {
      target.webContents.send(YUNA_BROWSER_CONTROL_CHANNEL, { ...command, commandId });
    } catch {
      pendingCommands.settle(
        commandId,
        createBrowserCommandError('window-destroyed', 'browser-window-send-failed'),
      );
    }
    if (isQuickRead) {
      // info 三秒独立探针：页面仍应答则继续等预算，确认卡死才快速返回 unresponsive
      quickReadTimer = setTimeout(() => {
        if (!pendingCommands.has(commandId)) {
          return;
        }
        const contents = resolveTargetWebContents({ hostKey, tabId });
        void probeTargetWebContents(
          contents,
          QUICK_READ_PROBE_TIMEOUT_MS,
        ).then((responsive) => {
          if (responsive || !pendingCommands.has(commandId)) {
            return;
          }
          const error =
            `unresponsive: ${command.type} did not answer an independent probe. ` +
            'Call reload or navigate (goto) to reload the page, or close the tab and open it again.';
          unresponsiveTargets.set(quickKey, error);
          pendingCommands.settle(
            commandId,
            createBrowserCommandError('unresponsive', error),
          );
        });
      }, QUICK_READ_FAIL_FAST_MS);
      (quickReadTimer as unknown as { unref?: () => void }).unref?.();
    }
  });
  return resultPromise.finally(() => {
    if (quickReadTimer) {
      clearTimeout(quickReadTimer);
    }
    detachBrowserWindowIfIdle(hostKey, pendingCommands);
  });
};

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
  if (!commandId) {
    return false;
  }
  if (payload.ok === true) {
    return pendingCommands.settle(commandId, createBrowserCommandSuccess(payload.result));
  }
  return pendingCommands.settle(
    commandId,
    createBrowserCommandError(
      'rejected',
      typeof payload.error === 'string' ? payload.error : undefined,
    ),
  );
};

/** 配置热更新：独立浏览器窗口已开时推送 applyConfig 命令（不自动开窗） */
export const sendApplyConfigToBrowserWindow = (
  hostKey: string,
  config: Partial<YunaBrowserConfigLike>,
): boolean => dispatchBrowserControl(hostKey, { type: 'applyConfig', config });

/** 按宿主推送消息到宿主窗口渲染层（宿主存活时；宿主即 yunaWinId 对应窗口） */
export const sendToHostWindow = (hostKey: string, channel: string, payload: unknown): boolean => {
  const win = getYunaWindowById(hostKey);
  if (!win) {
    return false;
  }
  win.webContents.send(channel, payload);
  return true;
};

/** 判定宿主窗口是否存活 */
export const isHostWindowAlive = (hostKey: string): boolean => !!getYunaWindowById(hostKey);

/**
 * 确保内置浏览器会话已安装下载跟踪（点击触发下载也能被记录）
 * @returns 找到页面 webContents 时返回 true
 */
export const ensureBuiltInBrowserDownloadTracking = (options: {
  hostKey: string;
  tabId?: string;
  workspaceRoot: string | null;
}): boolean => {
  const contents = resolveTargetWebContents({
    hostKey: options.hostKey,
    tabId: options.tabId,
  });
  if (!contents) {
    return false;
  }
  installBrowserDownloadTracker(contents.session, {
    downloadDir: resolveBrowserDownloadDir(options.workspaceRoot),
  });
  return true;
};

/**
 * 在内置浏览器页面执行主进程动作（下载 / PDF / Cookie / StorageState / Frame）
 */
export const executeBuiltInBrowserSurfaceAction = async (options: {
  hostKey: string;
  tabId?: string;
  workspaceRoot: string | null;
  input: BrowserSurfaceActionInput;
}): Promise<BrowserSurfaceActionResult> => {
  const contents = resolveTargetWebContents({
    hostKey: options.hostKey,
    tabId: options.tabId,
  });
  if (!contents) {
    return {
      ok: false,
      error:
        'browser-page-not-found: no page is loaded in the built-in browser window. Call navigate first.',
    };
  }
  return executeBrowserSurfaceAction({
    target: { webContents: contents },
    input: options.input,
    workspaceRoot: options.workspaceRoot,
  });
};

/** 退出清理：清空待回执命令并解绑全部窗口监听 */
export function disposeBrowserCommandChannel(): void {
  pendingCommands.clear();
  unresponsiveTargets.clear();
  disposeBrowserWindowBindings();
}
