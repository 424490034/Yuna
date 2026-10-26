/**
 * provider 会话状态（账号级 / 端点级分层）
 *
 * 口径：
 * - 会话状态里混有两类事实：**端点级**（同一端点所有账号共享，切账号应保留）
 *   与**账号级**（只对当前账号成立，切账号必须重置）；
 * - 凭据轮换时只清账号级字段，端点级字段保留，避免把所有被拒绝的请求再打一遍。
 */

/** 会话状态记录（按 provider 归集） */
export type ProviderSessionRecord = Record<string, unknown>;

/** 账号级字段表（按 provider 标识） */
export const ACCOUNT_SCOPED_KEYS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  // info 账号级：套餐能力探测结果（换账号需重新探测）
  anthropic: ['fastModeDisabled'],
  // info 账号级：会话链基线属于创建响应的账号
  'openai-responses': ['previousResponseId', 'responseChainBaseline'],
  // info 账号级：工作流与账号绑定
  'gitlab-duo': ['activeWorkflowId'],
});

/**
 * 读取某 provider 的账号级字段
 *
 * @param providerId provider 标识
 * @returns 账号级字段名（无登记时空数组）
 */
export function accountScopedKeysOf(providerId: string): readonly string[] {
  return ACCOUNT_SCOPED_KEYS[providerId.trim().toLowerCase()] ?? [];
}

/**
 * 重置账号级会话状态（保留端点级事实）
 *
 * @param states provider → 状态记录
 * @returns 实际清理的字段数
 */
export function resetAccountScopedProviderSessionState(
  states: Map<string, ProviderSessionRecord>,
): number {
  let cleared = 0;
  for (const [providerId, record] of states) {
    cleared += resetAccountScopedProviderSessionRecord(providerId, record);
  }
  return cleared;
}

/**
 * 重置单条会话记录的账号级字段（保留端点级事实）
 *
 * @param providerId provider 标识
 * @param record 会话状态记录
 * @returns 实际清理的字段数
 */
export function resetAccountScopedProviderSessionRecord(
  providerId: string,
  record: ProviderSessionRecord,
): number {
  let cleared = 0;
  for (const key of accountScopedKeysOf(providerId)) {
    if (key in record) {
      delete record[key];
      cleared += 1;
    }
  }
  return cleared;
}

/**
 * 判定字段是否账号级
 *
 * @param providerId provider 标识
 * @param key 字段名
 * @returns 是否账号级
 */
export function isAccountScopedKey(providerId: string, key: string): boolean {
  return accountScopedKeysOf(providerId).includes(key);
}

/** 账号切换时需要清理的已注册状态（按 provider 归组） */
const registeredResetters = new Map<string, Set<() => void>>();

/**
 * 注册账号级状态清���器（返回注销函数）
 * @param providerId provider 标识
 * @param reset 清理动作
 * @returns 注销函数
 */
export function registerAccountScopedStateResetter(
  providerId: string,
  reset: () => void,
): () => void {
  const key = providerId.trim().toLowerCase();
  const set = registeredResetters.get(key) ?? new Set<() => void>();
  set.add(reset);
  registeredResetters.set(key, set);
  return () => {
    set.delete(reset);
  };
}

/**
 * 清理指定 provider 已注册的账号级状态
 * @param providerId provider 标识
 * @returns 执行清理的注册项数
 */
export function resetRegisteredAccountScopedState(providerId: string): number {
  const reset = registeredResetters.get(providerId.trim().toLowerCase());
  if (!reset) {
    return 0;
  }
  for (const action of reset) {
    action();
  }
  return reset.size;
}
