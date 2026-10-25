/**
 * 子代理派生深度纯逻辑
 *
 * 口径：主轮父深度为 0，每次派生 +1；非法深度回退 0。
 */

/**
 * 计算子任务深度
 *
 * @param parentDepth 父级深度
 * @returns 子级深度
 */
export function nextSpawnDepth(parentDepth: unknown): number {
  const depth =
    typeof parentDepth === 'number' && Number.isFinite(parentDepth) && parentDepth >= 0
      ? parentDepth
      : 0;
  return depth + 1;
}
