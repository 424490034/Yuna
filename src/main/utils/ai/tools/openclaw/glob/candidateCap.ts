/** glob 候选硬上限：全量排序前先截候选，防止万级候选拖慢主进程 */

/**
 * 计算候选硬上限。
 * @param limit 模型请求的返回上限
 * @returns 候选硬上限（至少 2000）
 */
export function globCandidateCap(limit: number): number {
  return Math.max(limit * 10, 2000);
}
