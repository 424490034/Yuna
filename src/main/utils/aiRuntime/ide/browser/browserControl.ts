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
  type BrowserCommandTargetClaim,
  type BrowserCommandTimeoutInput,
} from './browserCommandPending';
import {
  QUICK_READ_FAIL_FAST_MS,
  QUICK_READ_PROBE_TIMEOUT_MS,
} from './browserReadBudget';
import {
  getBrowserMetricsSnapshot,
  recordBrowserOperationMetric,
  type BrowserMetricFailFastReason,
  type BrowserMetricOperation,
  type BrowserMetricsSnapshot,
} from './browserMetrics';
import {
  attachBrowserWindowCleanup,
  detachBrowserWindowIfIdle,
  disposeBrowserWindowBindings,
  getBrowserWindowBindingCount,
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
import { resolveBrowserDownloadDir } from './browserDownloadTracker';
import { installYunaBrowserDownloadTracking } from './browserDownloadBridge';
import { recordBrowserCommandMetric } from './browserMetricsCore';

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

/** 不参与标签占用判定的命令：状态读取、配置下发与恢复动作必须始终可用 */
const BUSY_EXEMPT_COMMANDS = new Set([
  ...RECOVERY_COMMANDS,
  'getActiveTab',
  'applyConfig',
]);

/** 非恢复命令：目标已陈旧或被占用时直接失败，避免继续排队到超时 */
const STALE_EXEMPT_COMMANDS = new Set([
  'navigate',
  'reload',
  'goBack',
  'goForward',
  'stop',
  'closeTab',
  'closeSidebar',
  'getActiveTab',
  'applyConfig',
]);

/** 回执中表示标签页已被关闭或不再存在的错误片段 */
const STALE_TAB_ERROR_PATTERN =
  /tab[-_ ]?not[-_ ]?found|no[-_ ]?such[-_ ]?tab|tab[-_ ]?gone|tab[-_ ]?closed|target[-_ ]?closed|webview[-_ ]?not[-_ ]?found/i;

/** 计入「打开」指标的命令：页面加载与导航，不含状态读取 */
const OPEN_METRIC_COMMANDS = new Set(['navigate', 'reload', 'goBack', 'goForward']);

/** 命令类型 → 指标操作类别 */
function resolveMetricOperation(commandType: string): BrowserMetricOperation {
  if (OPEN_METRIC_COMMANDS.has(commandType)) {
    return 'open';
  }
  if (commandType === 'screenshotPage') {
    return 'screenshot';
  }
  if (commandType === 'readPage') {
    return 'observe';
  }
  return 'command';
}

/** 浏览器孤儿指标：陈旧 / 无响应目标与未结算命令，用于回读与回归对比 */
export interface BrowserOrphanMetrics {
  /** 孤儿目标总数（陈旧 + 无响应） */
  total: number;
  /** 已标记陈旧的标签数 */
  staleTargets: number;
  /** 已隔离的无响应标签数 */
  unresponsiveTargets: number;
  /** 仍在等待回执的命令数 */
  pendingCommands: number;
  /** 当前绑定的浏览器窗口数 */
  windowBindings: number;
}

/** 浏览器命令指标快照：操作计数 + 延迟 + fail-fast + 孤儿数 */
export interface BrowserCommandMetricsSnapshot extends BrowserMetricsSnapshot {
  /** 孤儿与占用概况 */
  orphans: BrowserOrphanMetrics;
}

/** hostKey + tabId → 无响应恢复指引 */
const unresponsiveTargets = new Map<string, string>();

/** hostKey + tabId → 陈旧标签原因（关闭/空白页/后端已无该标签） */
const staleTargets = new Map<string, { reason: string; markedAt: number }>();

/** 生成隔离键（未指定 tabId 时按窗口级） */
function quarantineKey(hostKey: string, tabId?: string): string {
  return `${hostKey}\u0000${tabId ?? ''}`;
}

/** 生成陈旧原因文案（指名目标与恢复/关闭路径） */
function buildStaleTargetReason(tabLabel: string, detail: string): string {
  return (
    `stale-target: ${tabLabel} is no longer usable: ${detail}. ` +
    'Call navigate or reload to recover it, or closeTab to close it; getActiveTab lists the live tabs.'
  );
}

/** 记录陈旧标签并输出失败日志 */
function markTargetStale(hostKey: string, tabId: string | undefined, reason: string): void {
  const key = quarantineKey(hostKey, tabId);
  const existing = staleTargets.get(key);
  if (existing?.reason === reason) {
    return;
  }
  staleTargets.set(key, { reason, markedAt: Date.now() });
  console.warn('[browserControl] browser tab marked stale', {
    hostKey,
    tabId: tabId ?? '',
    reason,
  });
}

/** 读取陈旧标签原因 */
function readStaleTargetReason(hostKey: string, tabId?: string): string | undefined {
  return staleTargets.get(quarantineKey(hostKey, tabId))?.reason;
}

/** 清除宿主的全部陈旧标记（导航/关闭/销毁后调用） */
function clearHostStaleTargets(hostKey: string): void {
  for (const key of [...staleTargets.keys()]) {
    if (key.startsWith(`${hostKey}\u0000`)) {
      staleTargets.delete(key);
    }
  }
}

/** 读取页面 URL（不可用或读取失败时返回 undefined） */
function readTargetUrl(target: { getURL?: () => string } | null): string | undefined {
  if (!target || typeof target.getURL !== 'function') {
    return undefined;
  }
  try {
    const url = target.getURL();
    return typeof url === 'string' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** 判断目标是否为空白页（尚未提交导航或停留 about:blank） */
function isBlankTargetUrl(url: string | undefined): boolean {
  if (url === undefined) {
    return false;
  }
  const trimmed = url.trim();
  return trimmed === '' || trimmed === 'about:blank' || trimmed.startsWith('about:blank#');
}

/** 读取命令中的 tabId */
function readCommandTabId(
  command: Omit<YunaBrowserControlCommand, 'commandId'>,
): string | undefined {
  const tabId = command.tabId;
  return typeof tabId === 'string' && tabId ? tabId : undefined;
}

/** 读取调用方标识 */
function readCommandOwner(input?: BrowserCommandTimeoutInput): string | undefined {
  if (!input || typeof input === 'number') {
    return undefined;
  }
  const owner = input.owner;
  return typeof owner === 'string' && owner ? owner : undefined;
}

/**
 * 生成 busy 快速失败结果：指名占用命令、占用时长与占用方，
 * 并区分「调用方自己并发」与「其它调用方正在驱动」两种处理建议。
 */
function createBusyTargetError(options: {
  hostKey: string;
  tabId?: string;
  commandType: string;
  owner?: string;
  occupant: BrowserCommandTargetClaim;
}): BrowserCommandResult {
  const { tabId, owner, occupant } = options;
  const tabLabel = tabId ? `tab ${JSON.stringify(tabId)}` : 'the active tab';
  const elapsed = Math.max(0, Date.now() - occupant.startedAt);
  const ownCall =
    owner !== undefined &&
    occupant.ownerId !== undefined &&
    occupant.ownerId === owner;
  let reason: string;
  if (ownCall) {
    reason =
      `another call on this tab is still running (${occupant.commandType}, ${elapsed}ms). ` +
      'Await each call before starting the next instead of running them together, or group the steps in one command.';
  } else {
    const occupantLabel = occupant.ownerId
      ? `caller ${JSON.stringify(occupant.ownerId)}`
      : 'another caller';
    reason =
      `${occupantLabel} is driving it with ${occupant.commandType} (still running for ${elapsed}ms). ` +
      'Tabs are shared: wait for that caller to finish, or use another tab.';
  }
  console.warn('[browserControl] rejected command on busy browser tab', {
    hostKey: options.hostKey,
    tabId: tabId ?? '',
    commandType: options.commandType,
    occupant: occupant.commandType,
    occupantOwner: occupant.ownerId ?? '',
    elapsedMs: elapsed,
  });
  return createBrowserCommandError('busy', `busy: ${tabLabel} is busy: ${reason}`);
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
    clearHostStaleTargets(hostKey);
    return false;
  }
  // info 即发即忘的导航/刷新/关闭也要解除隔离与陈旧标记，保证卡死或空白页面可恢复
  if (RECOVERY_COMMANDS.has(String(command.type))) {
    clearHostQuarantine(hostKey);
    clearHostStaleTargets(hostKey);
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
  // info 指标起点在窗口解析前，no-window 等零等待失败也计入延迟分布
  const startedAt = Date.now();
  const operation = resolveMetricOperation(String(command.type));
  let metricRecorded = false;
  // info 每条命令只记录一次，同时写入操作聚合与命令分位指标
  const record = (result: BrowserCommandResult): BrowserCommandResult => {
    if (!metricRecorded) {
      metricRecorded = true;
      const durationMs = Date.now() - startedAt;
      recordBrowserOperationMetric({
        operation,
        ok: result.ok,
        durationMs,
        ...(result.ok ? {} : { reason: (result.errorCode ?? 'rejected') as BrowserMetricFailFastReason }),
      });
      recordBrowserCommandMetric({
        type: String(command.type),
        ok: result.ok,
        ...(result.errorCode ? { errorCode: result.errorCode } : {}),
        durationMs,
      });
    }
    return result;
  };
  const target = resolveBrowserWindow(hostKey);
  if (!target) {
    clearHostQuarantine(hostKey);
    clearHostStaleTargets(hostKey);
    return Promise.resolve(record(createBrowserCommandError('no-window')));
  }
  attachBrowserWindowCleanup({ hostKey, target, pending: pendingCommands });

  const commandId = randomUUID();
  const commandType = String(command.type);
  const tabId = readCommandTabId(command);
  const isQuickRead = QUICK_READ_COMMANDS.has(commandType);
  const quickKey = quarantineKey(hostKey, tabId);
  const owner = readCommandOwner(timeout);
  if (RECOVERY_COMMANDS.has(commandType)) {
    // info 导航/刷新/关闭会替换页面渲染进程，是卡死或空白页面的恢复路径
    clearHostQuarantine(hostKey);
    clearHostStaleTargets(hostKey);
  } else {
    const staleReason = STALE_EXEMPT_COMMANDS.has(commandType)
      ? undefined
      : readStaleTargetReason(hostKey, tabId);
    if (staleReason) {
      // info 陈旧标签不会再有有效回执，直接失败并指名恢复/关闭路径，避免排队到超时
      return Promise.resolve(record(createBrowserCommandError('stale-target', staleReason)));
    }
    if (isQuickRead) {
      const blocked = unresponsiveTargets.get(quickKey);
      if (blocked) {
        return Promise.resolve(record(createBrowserCommandError('unresponsive', blocked)));
      }
    }
    // info 同一标签已有在途命令：不排队等待，立即指名占用者与原因
    if (!BUSY_EXEMPT_COMMANDS.has(commandType)) {
      const occupant = pendingCommands.getTargetOccupant(quickKey);
      if (occupant) {
        return Promise.resolve(
          record(
            createBusyTargetError({
              hostKey,
              ...(tabId ? { tabId } : {}),
              commandType,
              ...(owner ? { owner } : {}),
              occupant,
            }),
          ),
        );
      }
    }
  }

  const claimsTarget = !BUSY_EXEMPT_COMMANDS.has(commandType);
  const deadlineAt = resolveBrowserCommandDeadline(timeout);
  let quickReadTimer: ReturnType<typeof setTimeout> | undefined;
  const resultPromise = new Promise<BrowserCommandResult>((resolve) => {
    pendingCommands.register({
      hostKey,
      commandId,
      timeoutMs: resolveBrowserCommandTimeout(timeout),
      ...(deadlineAt !== undefined ? { deadlineAt } : {}),
      quickRead: isBrowserQuickReadTimeout(timeout),
      ...(claimsTarget
        ? {
            targetKey: quickKey,
            commandType,
            ...(tabId ? { tabId } : {}),
            ...(owner ? { ownerId: owner } : {}),
          }
        : {}),
      // info 回执、超时、窗口销毁与取消都经此结算，指标在此统一落账
      resolve: (result: BrowserCommandResult) => {
        resolve(record(result));
      },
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
        const url = readTargetUrl(contents);
        void probeTargetWebContents(
          contents,
          QUICK_READ_PROBE_TIMEOUT_MS,
        ).then((responsive) => {
          if (responsive || !pendingCommands.has(commandId)) {
            return;
          }
          if (!contents) {
            // info 页面 webContents 已不存在：标签已关闭或回收，标记陈旧并快速失败
            markTargetStale(
              hostKey,
              tabId,
              buildStaleTargetReason(
                tabId ? `tab ${JSON.stringify(tabId)}` : 'the active tab',
                'its page webContents is gone',
              ),
            );
          } else if (isBlankTargetUrl(url)) {
            // info 停留在空白页且不再应答：属于陈旧 blank 标签，恢复/关闭前不再重试
            markTargetStale(
              hostKey,
              tabId,
              buildStaleTargetReason(
                tabId ? `tab ${JSON.stringify(tabId)}` : 'the active tab',
                `it is stuck on ${(url ?? '').trim() || 'about:blank'} and did not answer a probe`,
              ),
            );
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
  return resultPromise
    .finally(() => {
      if (quickReadTimer) {
        clearTimeout(quickReadTimer);
      }
      detachBrowserWindowIfIdle(hostKey, pendingCommands);
    })
    .then(record);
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
  const errorText = typeof payload.error === 'string' ? payload.error : undefined;
  if (errorText && STALE_TAB_ERROR_PATTERN.test(errorText)) {
    // info 渲染层明确表示标签已不存在：标记陈旧，后续命令直接失败而不是逐个超时
    const targetKey = pendingCommands.getTargetKey(commandId);
    const hostKey = targetKey?.split('\u0000')[0] ?? '';
    const tabId = pendingCommands.getTargetTabId(commandId);
    if (hostKey) {
      markTargetStale(
        hostKey,
        tabId,
        buildStaleTargetReason(
          tabId ? `tab ${JSON.stringify(tabId)}` : 'the active tab',
          errorText,
        ),
      );
    }
  }
  return pendingCommands.settle(
    commandId,
    createBrowserCommandError('rejected', errorText),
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
  installYunaBrowserDownloadTracking(contents.session, {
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

/** 读取浏览器控制通道诊断信息（回归测试与观测用） */
export function getBrowserControlDiagnostics(): {
  pendingCommands: number;
  windowBindings: number;
  staleTargets: number;
  unresponsiveTargets: number;
  busyTargets: number;
} {
  return {
    pendingCommands: pendingCommands.size(),
    windowBindings: getBrowserWindowBindingCount(),
    staleTargets: staleTargets.size,
    unresponsiveTargets: unresponsiveTargets.size,
    busyTargets: pendingCommands.countTargets(),
  };
}

/**
 * 读取浏览器命令指标：操作计数、延迟、fail-fast 分类与孤儿数。
 * 返回值只含数值与固定分类，不含 URL、标题或页面正文。
 */
export function getBrowserCommandMetrics(): BrowserCommandMetricsSnapshot {
  const staleCount = staleTargets.size;
  const unresponsiveCount = unresponsiveTargets.size;
  // info 同一目标既可能陈旧又无响应，孤儿总数按目标键去重，避免重复计数
  const orphanTargets = new Set<string>([
    ...staleTargets.keys(),
    ...unresponsiveTargets.keys(),
  ]);
  return {
    ...getBrowserMetricsSnapshot(),
    orphans: {
      total: orphanTargets.size,
      staleTargets: staleCount,
      unresponsiveTargets: unresponsiveCount,
      pendingCommands: pendingCommands.size(),
      windowBindings: getBrowserWindowBindingCount(),
    },
  };
}

/** 读取指定标签的陈旧原因（未标记返回 undefined） */
export function getBrowserStaleTargetReason(
  hostKey: string,
  tabId?: string,
): string | undefined {
  return readStaleTargetReason(hostKey, tabId);
}

/** 退出清理：清空待回执命令、隔离与陈旧标记并解绑全部窗口监听 */
export function disposeBrowserCommandChannel(): void {
  pendingCommands.clear();
  unresponsiveTargets.clear();
  staleTargets.clear();
  disposeBrowserWindowBindings();
}
