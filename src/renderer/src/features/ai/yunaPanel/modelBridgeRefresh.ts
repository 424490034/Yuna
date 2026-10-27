// info yuna 模型桥刷新调度：订阅设置变更广播并去抖触发设置与平台目录重载
import { refreshYunaSettings } from './modelBridgeCore';

// info 去抖窗口：合并连续广播，避免写库/广播回流造成 RPC 风暴
const MODEL_REFRESH_DEBOUNCE_MS = 200;

// info 挂起的去抖定时器
let refreshTimer: ReturnType<typeof setTimeout> | null = null;

// info 共享壳订阅的取消函数
let unsubscribeShell: (() => void) | null = null;

// info 壳订阅是否仍有效（卸载后忽略已捕获回调的迟到触发）
let shellListenerActive = false;

// info 共享订阅者数量
let subscriberCount = 0;

// info 判断设置域是否影响模型列表（空路径按未知域保守刷新）
function shouldRefresh(path: string | undefined): boolean {
  const domain = (path ?? '').trim();
  if (!domain) {
    return true;
  }
  return domain === 'models' || domain.startsWith('models.') || domain === 'defaultModel';
}

// info 取消挂起的去抖刷新
export function cancelScheduledModelRefresh(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

// info 去抖调度：仅保留最后一个定时器
function scheduleModelRefresh(): void {
  cancelScheduledModelRefresh();
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    void refreshYunaSettings();
  }, MODEL_REFRESH_DEBOUNCE_MS);
}

// info 建立平台窗口设置变更订阅（yuna-shell:settingsChanged）
function attachShellSubscription(): void {
  if (typeof window === 'undefined' || unsubscribeShell) {
    return;
  }
  const shell = window.yunaShell;
  if (!shell?.subscribeSettingsChanged) {
    return;
  }
  shellListenerActive = true;
  const unsubscribe = shell.subscribeSettingsChanged((payload) => {
    if (!shellListenerActive) {
      return;
    }
    if (shouldRefresh(payload?.path)) {
      scheduleModelRefresh();
    }
  });
  unsubscribeShell = typeof unsubscribe === 'function' ? unsubscribe : null;
}

// info 订阅模型刷新：多组件共用一份壳订阅，全部卸载后取消并清理挂起刷新
export function subscribeYunaModelRefresh(): () => void {
  subscriberCount += 1;
  attachShellSubscription();
  let active = true;
  return () => {
    if (!active) {
      return;
    }
    active = false;
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0) {
      shellListenerActive = false;
      unsubscribeShell?.();
      unsubscribeShell = null;
      cancelScheduledModelRefresh();
    }
  };
}

// info 供测试清理共享订阅与去抖状态
export function resetYunaModelRefreshForTests(): void {
  cancelScheduledModelRefresh();
  shellListenerActive = false;
  unsubscribeShell?.();
  unsubscribeShell = null;
  subscriberCount = 0;
}
