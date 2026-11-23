/**
 * 主窗口可见闸门：延后服务必须等窗口先显示再执行，避免后台恢复抢占首帧。
 * 仅依赖最小窗口接口，便于单测注入。
 */

/** 窗口可见性事件源最小接口（BrowserWindow 满足该形状） */
export interface WindowVisibilitySource {
  /** 窗口当前是否可见 */
  isVisible: () => boolean;
  /** 监听一次性事件 */
  once: (event: 'show', listener: () => void) => void;
  /** 移除事件监听 */
  removeListener: (event: 'show', listener: () => void) => void;
}

/** 默认可见等待上限：避免窗口被配置为隐藏启动时延后任务永久等待 */
export const WINDOW_VISIBLE_TIMEOUT_MS = 2000;

/**
 * 等待窗口可见。
 * 已可见立即返回；否则等待一次 show 事件，超时后兜底放行并清理监听。
 */
export function waitForWindowVisible(
  source: WindowVisibilitySource,
  timeoutMs = WINDOW_VISIBLE_TIMEOUT_MS,
): Promise<void> {
  if (source.isVisible()) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    /** 是否已收尾，防止 show 事件与超时重复触发 */
    let settled = false;

    /** 统一收尾：清理监听与定时器后放行 */
    const done = (): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      source.removeListener('show', done);
      resolve();
    };

    const timer = setTimeout(done, timeoutMs);
    source.once('show', done);
  });
}
