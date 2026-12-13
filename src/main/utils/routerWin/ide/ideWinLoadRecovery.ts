/**
 * IDE 窗口加载恢复控制器
 *
 * 背景：首启偶发 Chromium network service 崩溃后，loadURL 的 Promise 既不 resolve
 * 也不 reject、ready-to-show 不触发，窗口永久停留在 about:blank 不可见。
 * 治本策略：加载失败/超时按有限次数重试；重试耗尽仍不可见时强制显示窗口兜底，
 * 保证窗口生命周期永不因加载停滞而卡死。
 * 纯状态机实现（定时器与窗口动作经注入传入），便于单测。
 */

/** 加载超时时间（毫秒）：超过视为加载停滞 */
export const IDE_URL_LOAD_TIMEOUT_MS = 20000;

/** 最大加载尝试次数（含首次） */
export const IDE_URL_LOAD_MAX_ATTEMPTS = 4;

/** 每次重试前的等待间隔（毫秒） */
export const IDE_URL_LOAD_RETRY_DELAY_MS = 500;

/** 窗口动作面（由宿主窗口适配，测试注入桩） */
export interface IdeLoadRecoveryWindow {
  /** 窗口是否已销毁 */
  isDestroyed(): boolean;
  /** 显示并聚焦窗口（兜底路径） */
  showWindow(): void;
}

/** 定时器注入面（生产用 setTimeout/clearTimeout，测试用假时钟） */
export interface IdeLoadRecoveryTimers {
  set(handler: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** 加载恢复控制器接口 */
export interface IdeLoadRecoveryController {
  /** 发起一次加载尝试（内部带超时看门狗） */
  attempt(): void;
  /** 渲染层就绪（ready-to-show / did-finish-load）通知：终止看门狗与重试链 */
  notifyReady(): void;
  /** 加载失败通知（did-fail-load / loadURL reject）：取消看门狗并进入重试链 */
  notifyFailure(): void;
}

/** 生产定时器适配 */
const nodeTimers: IdeLoadRecoveryTimers = {
  set: (handler, ms) => setTimeout(handler, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * 创建 IDE 窗口加载恢复控制器。
 * 尝试令牌守卫：超时看门狗、loadURL reject、迟到的 did-fail-load 三路触发互不重复计数，
 * 就绪后的任何失败事件一律忽略（正常使用中的导航失败不属于启动恢复职责）。
 *
 * @param window 窗口动作面
 * @param doLoad 实际加载动作（每次尝试调用一次，如 win.loadURL(url).catch(...)）
 * @param options 注入项（定时器；供测试覆盖）
 * @returns 控制器（notifyReady / notifyFailure 供窗口事件回调）
 */
export function createIdeLoadRecoveryController(
  window: IdeLoadRecoveryWindow,
  doLoad: () => void,
  options?: { timers?: IdeLoadRecoveryTimers },
): IdeLoadRecoveryController {
  const timers = options?.timers ?? nodeTimers;
  // 是否已进入终态（就绪或兜底显示），此后不再重试
  let settled = false;
  // 已发起的加载尝试次数（含首次）
  let attempts = 0;
  // 当前尝试令牌（每次 attempt 自增，旧令牌的定时器回调全部失效）
  let token = 0;
  // 挂起的看门狗/延迟重试句柄
  let pendingHandle: unknown = null;

  /** 清理挂起定时器 */
  const clearPending = (): void => {
    if (pendingHandle !== null) {
      timers.clear(pendingHandle);
      pendingHandle = null;
    }
  };

  /** 加载停滞/失败后的恢复路径：有限重试，耗尽后强制显示兜底 */
  const recover = (): void => {
    if (settled || window.isDestroyed()) {
      return;
    }
    if (attempts >= IDE_URL_LOAD_MAX_ATTEMPTS) {
      // info 重试耗尽：宁可显示空白窗口也不让窗口永久不可见
      settled = true;
      clearPending();
      window.showWindow();
      return;
    }
    pendingHandle = timers.set(() => {
      pendingHandle = null;
      attempt();
    }, IDE_URL_LOAD_RETRY_DELAY_MS);
  };

  /** 发起一次加载尝试并挂超时看门狗 */
  const attempt = (): void => {
    if (settled || window.isDestroyed()) {
      return;
    }
    attempts += 1;
    token += 1;
    const currentToken = token;
    clearPending();
    // info 超时看门狗：network service 崩溃等场景下 loadURL 永不落定，超时按失败恢复
    pendingHandle = timers.set(() => {
      if (settled || token !== currentToken) {
        return;
      }
      pendingHandle = null;
      recover();
    }, IDE_URL_LOAD_TIMEOUT_MS);
    doLoad();
  };

  return {
    attempt,
    notifyReady: () => {
      settled = true;
      clearPending();
    },
    notifyFailure: () => {
      if (settled || window.isDestroyed() || pendingHandle === null) {
        return;
      }
      // info 失败先到（loadURL reject / did-fail-load）：取消看门狗立即恢复，不等超时
      pendingHandle = null;
      recover();
    },
  };
}
