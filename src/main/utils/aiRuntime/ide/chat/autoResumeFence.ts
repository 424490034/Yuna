/**
 * autoResumeFence — 用户中止闸门单例（主进程共享）
 *
 * 用户显式中止某会话后，该会话的一切「自主开轮」暂停：
 * 目标续跑 / 通用续跑 / 后台结果空闲兜底 / 常驻服务完成通知。
 * 只有用户再次显式发消息、显式启动/继续目标、或线程被删除时才解除。
 */
import { createAutoResumeFence, type AutoResumeFence } from './autoResumeFenceCore';

/** 进程级单例（主进程内所有自主派发点共用同一闸门） */
const fence: AutoResumeFence = createAutoResumeFence();

/**
 * 置位闸门（用户中止时调用）。
 * @param threadId 线程 id
 * @param reason 置位原因（诊断用）
 */
export function setAutoResumeFence(threadId: string, reason: string): void {
  fence.set(threadId, reason);
}

/**
 * 解除闸门（用户显式发消息 / 显式继续 / 显式启动目标时调用）。
 * @param threadId 线程 id
 * @returns 是否原本处于置位态
 */
export function clearAutoResumeFence(threadId: string): boolean {
  return fence.clear(threadId);
}

/**
 * 查询线程是否被闸门阻断自主开轮。
 * @param threadId 线程 id
 */
export function isAutoResumeFenced(threadId: string): boolean {
  return fence.isFenced(threadId);
}

/**
 * 读取闸门置位原因（诊断用）。
 * @param threadId 线程 id
 */
export function autoResumeFenceReason(threadId: string): string | null {
  return fence.reasonOf(threadId);
}

/** 清空全部闸门（应用退出 / 测试重置） */
export function clearAllAutoResumeFences(): void {
  fence.clearAll();
}
