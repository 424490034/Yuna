// info 等待窗口设置共享定义：根域 wait.windowMs 的默认值、上下界与归一化
// info 主进程消费与渲染层回显共用同一份语义，避免两端归一规则漂移

/** 等待窗口设置项 id（根域 wait 下的 windowMs） */
export const WAIT_WINDOW_SETTING_ID = 'wait.windowMs';

/** 等待窗口默认值（0 = 不改变既有等待行为） */
export const WAIT_WINDOW_DEFAULT_MS = 0;

/** 等待窗口定时器可接受的最大延迟（毫秒） */
export const WAIT_WINDOW_MAX_MS = 2_147_483_647;

/**
 * 归一等待窗口配置：非数字/非有限数/负数一律回落 0。
 * @param raw 设置中的原始值
 * @returns 0 到定时器上限之间的整数毫秒
 */
export function normalizeWaitWindowMs(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return WAIT_WINDOW_DEFAULT_MS;
  }
  return Math.min(Math.max(Math.floor(raw), 0), WAIT_WINDOW_MAX_MS);
}

/**
 * 从设置根快照读取 wait.windowMs。
 * @param snapshot 设置根快照
 * @returns 归一后的等待窗口（毫秒；0 = 沿用默认）
 */
export function readWaitWindowMsFromSettings(snapshot: unknown): number {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    return WAIT_WINDOW_DEFAULT_MS;
  }
  const wait = (snapshot as Record<string, unknown>).wait;
  if (!wait || typeof wait !== 'object' || Array.isArray(wait)) {
    return WAIT_WINDOW_DEFAULT_MS;
  }
  return normalizeWaitWindowMs((wait as Record<string, unknown>).windowMs);
}
