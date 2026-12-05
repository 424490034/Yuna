/**
 * planReferenceBridge — 线程级“已批准计划参考”内存桥（无 IO）。
 *
 * 批准记录由聊天 RPC 维护；系统提示装配在另一模块，二者通过本桥解耦：
 * RPC 在读取/追加批准后写入桥，装配点在构建系统提示时读取桥注入参考段。
 */

import type { ApprovedPlanReference } from './planApprovalCore';

/** 线程 → 已批准计划参考 */
const referenceByThread = new Map<string, ApprovedPlanReference>();

/**
 * 写入/清理线程的已批准计划参考（无路径且无标题视为清理）。
 * @param threadId 线程 id
 * @param reference 已批准计划参考
 */
export function setApprovedPlanReference(
  threadId: string,
  reference: ApprovedPlanReference | null,
): void {
  if (!threadId) {
    return;
  }
  if (!reference || (!reference.path && !reference.title)) {
    referenceByThread.delete(threadId);
    return;
  }
  referenceByThread.set(threadId, reference);
}

/**
 * 读取线程的已批准计划参考（无则 null）。
 * @param threadId 线程 id
 */
export function getApprovedPlanReference(threadId: string): ApprovedPlanReference | null {
  return referenceByThread.get(threadId) ?? null;
}

/**
 * 清理线程的已批准计划参考（线程删除/清空时调用）。
 * @param threadId 线程 id
 */
export function clearApprovedPlanReference(threadId: string): void {
  referenceByThread.delete(threadId);
}
