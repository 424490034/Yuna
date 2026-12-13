// info IDE 启动后的常用浏览器自动连接：延迟低优先级执行，连接失败最多重试 3 次
// info 仅在「外置浏览器 + 常用浏览器优先 + 扩展已安装」时启动 worker/relay，避免无扩展用户承担开销
// info 维护可查询的调度状态，并在应用退出时清理定时器与单飞标记

import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import { readCapabilitySettings } from '../settings/capabilitySettingsCore';
import {
  isBrowserRelayExtensionInstalled,
  readBrowserRelayStatus,
  resolveBrowserRelayEngineBuild,
} from './browserRelayCore';
import { ensureBrowserRelayExtensionUpgrade } from './browserRelayUpgradeAssembly';
import { ensureV2BrowserRelayNativeHost } from './v2/actions';
import { startPanelChatServer, type PanelChatServerHandle } from './panelChatServer';

/** 首次尝试延迟（毫秒；让主窗口与 IDE 初始化先完成） */
const INITIAL_DELAY_MS = 12_000;

/** 重试次数（首次尝试之外） */
const MAX_RETRIES = 3;

/** 重试间隔基数（毫秒，按次数递增） */
const RETRY_BASE_MS = 5_000;

/** 自动连接状态 */
export type BrowserRelayAutoConnectStatus =
  | 'idle'
  | 'scheduled'
  | 'connecting'
  | 'connected'
  | 'gave-up'
  | 'skipped'
  | 'disposed';

/** 自动连接状态快照 */
export interface BrowserRelayAutoConnectSnapshot {
  /** 当前状态 */
  status: BrowserRelayAutoConnectStatus;
  /** 已尝试次数 */
  attempts: number;
  /** 失败原因 */
  error?: string;
}

/** 是否已安排启动任务（避免重复调度） */
let scheduled = false;

/** 侧栏对话回环服务句柄 */
let panelChatServer: PanelChatServerHandle | null = null;

/** 是否已释放（释放后不再调度） */
let disposed = false;

/** 状态代际（释放后忽略旧任务） */
let generation = 0;

/** 当前状态 */
let status: BrowserRelayAutoConnectStatus = 'idle';

/** 已尝试次数 */
let attempts = 0;

/** 最近失败原因 */
let lastError: string | undefined;

/** 首次调度定时器 */
let initialTimer: ReturnType<typeof setTimeout> | null = null;

/** 重试等待定时器 */
let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** 重试等待唤醒器 */
let retryResolve: (() => void) | null = null;

/** 更新状态 */
function setStatus(next: BrowserRelayAutoConnectStatus): void {
  status = next;
}

/** 可取消的延迟，避免阻塞应用退出 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    retryResolve = resolve;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      retryResolve = null;
      resolve();
    }, ms);
    retryTimer.unref?.();
  });
}

/** 判断当前是否需要自动连接 */
function shouldAutoConnect(): boolean {
  const settings = readCapabilitySettings();
  return (
    settings.browserEngine === 'external' &&
    settings.externalBrowserMode === 'auto'
  );
}

/** 启动 relay 并检查连接状态；连接成功返回 true */
async function ensureConnectionOnce(): Promise<boolean> {
  try {
    const engineVersion = await getIdeToolWorkerClient().getEngineVersion();
    if (engineVersion) {
      await ensureBrowserRelayExtensionUpgrade(
        engineVersion,
        resolveBrowserRelayEngineBuild(),
      );
    }
  } catch {
    // info 引擎未就绪或升级装配失败：继续原有连接流程，不阻断启动
  }
  try {
    // info 自愈：扩展已装但原生主机缺失/未注册时补装，否则扩展无法接入 relay
    await ensureV2BrowserRelayNativeHost();
  } catch {
    // info 补装原生主机失败不阻断后续连接流程
  }
  try {
    const result = await getIdeToolWorkerClient().ensureBrowserRelay();
    if (result.connected) {
      return true;
    }
  } catch {
    // info worker/relay 暂不可用：继续走状态探测与重试，不打断 IDE 启动
  }
  try {
    const relayStatus = await readBrowserRelayStatus();
    return relayStatus.service.connected;
  } catch {
    return false;
  }
}

/** 执行自动连接与重试 */
async function runAutoConnect(runGeneration: number): Promise<void> {
  if (disposed || runGeneration !== generation) {
    return;
  }
  if (!shouldAutoConnect()) {
    setStatus('skipped');
    return;
  }
  if (!(await isBrowserRelayExtensionInstalled().catch(() => false))) {
    setStatus('skipped');
    return;
  }

  attempts = 0;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    if (disposed || runGeneration !== generation) {
      return;
    }
    if (attempt > 0) {
      await delay(RETRY_BASE_MS * attempt);
      if (disposed || runGeneration !== generation) {
        return;
      }
    }
    if (!shouldAutoConnect()) {
      setStatus('skipped');
      return;
    }
    attempts = attempt + 1;
    setStatus('connecting');
    const connected = await ensureConnectionOnce();
    if (disposed || runGeneration !== generation) {
      return;
    }
    if (connected) {
      setStatus('connected');
      lastError = undefined;
      return;
    }
  }
  lastError = 'relay-not-connected';
  setStatus('gave-up');
}

/** 安排一次启动后自动连接（幂等；仅调度一次） */
export function scheduleBrowserRelayAutoConnect(): void {
  if (scheduled || disposed) {
    return;
  }
  scheduled = true;
  setStatus('scheduled');
  void ensurePanelChatServer();
  initialTimer = setTimeout(() => {
    initialTimer = null;
    void runAutoConnect(generation);
  }, INITIAL_DELAY_MS);
  initialTimer.unref?.();
}

/** 读取自动连接状态快照 */
export function getBrowserRelayAutoConnectSnapshot(): BrowserRelayAutoConnectSnapshot {
  return {
    status,
    attempts,
    ...(lastError ? { error: lastError } : {}),
  };
}

/** 退出清理：清除定时器与调度/单飞标记 */
export function disposeBrowserRelayAutoConnect(): void {
  disposed = true;
  generation += 1;
  scheduled = false;
  if (initialTimer) {
    clearTimeout(initialTimer);
    initialTimer = null;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryResolve?.();
  retryResolve = null;
  attempts = 0;
  lastError = undefined;
  setStatus('disposed');
  if (panelChatServer) {
    void panelChatServer.stop().catch(() => undefined);
    panelChatServer = null;
  }
}

/** 启动侧栏对话回环服务（幂等） */
async function ensurePanelChatServer(): Promise<void> {
  if (panelChatServer || disposed) {
    return;
  }
  try {
    panelChatServer = await startPanelChatServer();
  } catch {
    panelChatServer = null;
  }
}
