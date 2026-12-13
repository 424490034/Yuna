/**
 * sideRequestRoleChainCore — 廉价模型侧请求的角色链（纯函数）
 *
 * 口径：
 * - 角色链按优先级给出候选，逐个尝试，首个成功即返回；
 * - 候选全部失败时抛最后一个错误，无候选返回 undefined；
 * - 中止信号在每次尝试前检查，避免向下一候选继续发请求。
 */

/** 默认候选哨兵：表示回退到主对话模型解析链 */
export const DEFAULT_ROLE_CANDIDATE = '__default__';

/** 单次候选尝试结果 */
export type RoleChainAttempt<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: unknown };

/**
 * 去重并有序构建角色链候选：空 id 跳过，末尾补默认候选。
 *
 * @param ids 角色模型条目 id 列表（按优先级）
 * @returns 去重后的候选链
 */
export function buildRoleChainCandidates(ids: readonly (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const id of ids) {
    const trimmed = id?.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    candidates.push(trimmed);
  }
  if (!seen.has(DEFAULT_ROLE_CANDIDATE)) {
    candidates.push(DEFAULT_ROLE_CANDIDATE);
  }
  return candidates;
}

/**
 * 运行角色链：逐个尝试候选，首个成功即返回。
 *
 * @param input 候选链、单次尝试函数与中止检查
 * @returns 首个成功的值；无候选返回 undefined
 * @throws 全部失败时抛最后一个错误；已中止且无历史错误时抛中止错误
 */
export async function runSideRequestRoleChain<T>(input: {
  /** 候选链（按优先级） */
  candidates: readonly string[];
  /** 单次尝试：返回成功值或错误 */
  attempt: (candidateId: string) => Promise<RoleChainAttempt<T>>;
  /** 中止检查（每次尝试前调用） */
  isAborted?: () => boolean;
}): Promise<T | undefined> {
  let lastError: unknown;
  for (const candidateId of input.candidates) {
    if (input.isAborted?.() === true) {
      throw lastError ?? new Error('side request aborted');
    }
    const outcome = await input.attempt(candidateId);
    if (outcome.ok) {
      return outcome.value;
    }
    lastError = outcome.error;
  }
  if (lastError !== undefined) {
    throw lastError;
  }
  return undefined;
}
