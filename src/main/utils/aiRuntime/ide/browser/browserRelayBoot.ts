// info IDE 启动后的常用浏览器自动连接：延迟低优先级执行，连接失败最多重试 3 次
// info 仅在「外置浏览器 + 常用浏览器优先 + 扩展已安装」时启动 worker/relay，避免无扩展用户承担开销

import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import { readCapabilitySettings } from '../settings/capabilitySettingsCore';
import {
  isBrowserRelayExtensionInstalled,
  readBrowserRelayStatus,
} from './browserRelayCore';

/** 首次尝试延迟（毫秒；让主窗口与 IDE 初始化先完成） */
const INITIAL_DELAY_MS = 12_000;

/** 重试次数（首次尝试之外） */
const MAX_RETRIES = 3;

/** 重试间隔基数（毫秒，按次数递增） */
const RETRY_BASE_MS = 5_000;

/** 是否已安排启动任务（避免重复调度） */
let scheduled = false;

/** 可 unref 的延迟，避免阻塞应用退出 */
function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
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
    const result = await getIdeToolWorkerClient().ensureBrowserRelay();
    if (result.connected) {
      return true;
    }
  } catch {
    // info worker/relay 暂不可用：继续走状态探测与重试，不打断 IDE 启动
  }
  try {
    const status = await readBrowserRelayStatus();
    return status.service.connected;
  } catch {
    return false;
  }
}

/** 执行自动连接与重试 */
async function runAutoConnect(): Promise<void> {
  if (!shouldAutoConnect()) {
    return;
  }
  if (!(await isBrowserRelayExtensionInstalled().catch(() => false))) {
    return;
  }

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    if (attempt > 0) {
      await delay(RETRY_BASE_MS * attempt);
    }
    if (!shouldAutoConnect()) {
      return;
    }
    if (await ensureConnectionOnce()) {
      return;
    }
  }
}

/** 安排一次启动后自动连接（幂等；仅调度一次） */
export function scheduleBrowserRelayAutoConnect(): void {
  if (scheduled) {
    return;
  }
  scheduled = true;
  const timer = setTimeout(() => {
    void runAutoConnect();
  }, INITIAL_DELAY_MS);
  timer.unref?.();
}
