/** 轻量节流工具（桌宠交互语音连点抑制） */

/**
 * 创建时间窗节流回调
 * @param fn 实际执行函数
 * @param intervalMs 节流窗口（毫秒）
 * @param now 当前时间源（测试可注入）
 * @returns 节流后的回调（窗口内被忽略时返回 false）
 */
export function createThrottledCallback<T extends unknown[]>(
  fn: (...args: T) => void,
  intervalMs: number,
  now: () => number = () => Date.now(),
): (...args: T) => boolean {
  /** 上次实际执行时间（负数保证首次一定执行） */
  let last = Number.NEGATIVE_INFINITY;
  return (...args: T): boolean => {
    const current = now();
    if (current - last < intervalMs) {
      return false;
    }
    last = current;
    fn(...args);
    return true;
  };
}
