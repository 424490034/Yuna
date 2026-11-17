/**
 * prewalkXdevDispatchStore — xd 设备派发元数据登记（按工具调用 id）
 *
 * 用途：实现判定需要知道 xd:// 派发时解析出的审批档位与只读声明；
 * 工具结果本身不携带这些元数据，故在派发点固化，判定时按 toolCallId 读取一次。
 * 仅为进程内短期记录：按创建顺序限量，超出淘汰最旧条目。
 */

import type { PrewalkXdevMeta } from './prewalkImplementationGateCore';

/** 记录上限（防长会话无限增长） */
const XDEV_DISPATCH_LIMIT = 500;

/** toolCallId → 派发元数据（Map 保留插入顺序） */
const dispatches = new Map<string, PrewalkXdevMeta>();

/** 登记一次 xd 派发（同 id 覆盖） */
export function recordPrewalkXdevDispatch(toolCallId: string, meta: PrewalkXdevMeta): void {
  const id = toolCallId.trim();
  if (!id) {
    return;
  }
  dispatches.delete(id);
  dispatches.set(id, meta);
  while (dispatches.size > XDEV_DISPATCH_LIMIT) {
    const oldest = dispatches.keys().next().value;
    if (typeof oldest !== 'string') {
      break;
    }
    dispatches.delete(oldest);
  }
}

/** 读取并移除派发元数据（判定消费一次） */
export function takePrewalkXdevDispatch(toolCallId: string): PrewalkXdevMeta | undefined {
  const id = toolCallId.trim();
  if (!id) {
    return undefined;
  }
  const meta = dispatches.get(id);
  dispatches.delete(id);
  return meta;
}

/** 清空（测试/线程清理） */
export function clearPrewalkXdevDispatches(): void {
  dispatches.clear();
}

/** 当前登记数量（观测） */
export function countPrewalkXdevDispatches(): number {
  return dispatches.size;
}
