/**
 * 交互门通知判定纯逻辑模块（无 Electron 依赖，可独立测试）
 */

/** 五类需要系统通知的交互门事件类型 */
export const INTERACTION_GATE_EVENT_TYPES: ReadonlySet<string> = new Set([
  'tool_approval_request',
  'cfg_approval_request',
  'user_input_request',
  'plan_question_request',
  'agent_mistake_limit',
]);

/**
 * 判断事件类型是否为需要通知的交互门
 * @param type 事件类型
 * @returns 是否命中五类门
 */
export function isInteractionGateEvent(type: string): boolean {
  return INTERACTION_GATE_EVENT_TYPES.has(type);
}

/** 窗口状态采样 */
export type WindowStateSample = { isFocused: boolean; isMinimized: boolean };

/**
 * 判断当前窗口状态是否需要系统通知（仅失焦或最小化时打扰）
 * @param sample 窗口焦点/最小化采样
 * @returns 是否应弹出通知
 */
export function shouldNotifyForWindow(sample: WindowStateSample): boolean {
  return !sample.isFocused || sample.isMinimized;
}

/**
 * 创建通知去重器（同线程同门类型在窗口期内只允许一次通知）
 * @param windowMs 去重窗口毫秒数
 * @param now 当前时间提供器（可注入便于测试）
 * @returns 判定函数：true=允许并登记；false=窗口期内抑制
 */
export function createNotificationDeduper(
  windowMs: number,
  now: () => number = Date.now,
): (threadId: string, type: string) => boolean {
  /** 线程+类型 → 最近一次触发时刻（允许与抑制均刷新，实现窗口顺延） */
  const lastAtByKey = new Map<string, number>();

  return (threadId: string, type: string): boolean => {
    const key = `${threadId}::${type}`;
    const ts = now();
    const lastAt = lastAtByKey.get(key);
    lastAtByKey.set(key, ts);
    if (lastAt === undefined) {
      return true;
    }
    return ts - lastAt >= windowMs;
  };
}
