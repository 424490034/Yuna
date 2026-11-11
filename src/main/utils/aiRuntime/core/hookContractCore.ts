/**
 * 钩子契约（多类钩子 + 异常隔离）
 *
 * 口径：
 * - 钩子类型：工具执行前（可拒绝 / 可改写入参）、工具执行后（可标注结果）、会话结束（可落盘）、
 *   应用退出前（可拒绝本次退出）；
 * - 钩子异常**不阻断主流程**（默认放行），异常进 `errors` 供观测；
 * - 前置钩子或退出前钩子显式拒绝时短路后续钩子并返回原因。
 */

/** 钩子类型 */
export type HookKind = 'pre-tool' | 'post-tool' | 'session-end' | 'pre-shutdown';

/** 钩子结论 */
export interface HookResult {
  /** 是否放行（前置钩子与退出前钩子的拒绝生效） */
  allow?: boolean;
  /** 拒绝原因 */
  reason?: string;
  /** 改写后的入参（仅前置钩子） */
  mutatedInput?: unknown;
  /** 标注信息（仅后置钩子） */
  note?: string;
}

/** 钩子执行载荷 */
export interface HookPayload {
  /** 工具名（工具类钩子有效） */
  toolName?: string;
  /** 入参 / 结果 */
  input?: unknown;
  /** 工具执行结果（仅后置钩子） */
  result?: unknown;
  /** 会话 id */
  sessionId?: string;
}

/** 钩子处理器 */
export type HookHandler = (
  payload: HookPayload,
) => Promise<HookResult | void> | HookResult | void;

/** 钩子定义 */
export interface HookDefinition {
  /** 名称（用于错误归因） */
  name: string;
  /** 类型 */
  kind: HookKind;
  /** 处理器 */
  handler: HookHandler;
}

/** 执行结论 */
export interface HookRunResult {
  /** 是否放行 */
  allowed: boolean;
  /** 拒绝原因 */
  blockedBy?: string;
  /** 拒绝说明 */
  reason?: string;
  /** 最终入参（可能被前置钩子改写） */
  input?: unknown;
  /** 各钩子结论 */
  results: Array<{ name: string; result?: HookResult }>;
  /** 异常（钩子名 + 说明） */
  errors: Array<{ name: string; message: string }>;
  /** 标注信息（后置钩子） */
  notes: string[];
}

/**
 * 执行指定类型的钩子
 *
 * @param kind 钩子类型
 * @param hooks 全部钩子（内部按类型过滤）
 * @param payload 执行载荷
 * @returns 执行结论
 */
export async function runHooks(
  kind: HookKind,
  hooks: readonly HookDefinition[],
  payload: HookPayload = {},
): Promise<HookRunResult> {
  const results: HookRunResult['results'] = [];
  const errors: HookRunResult['errors'] = [];
  const notes: string[] = [];
  let input = payload.input;
  let allowed = true;

  for (const hook of hooks) {
    if (hook.kind !== kind) {
      continue;
    }
    try {
      const result = await hook.handler({ ...payload, input });
      results.push({ name: hook.name, ...(result ? { result } : {}) });
      if (!result) {
        continue;
      }
      if (kind === 'pre-tool') {
        if (result.mutatedInput !== undefined) {
          input = result.mutatedInput;
        }
        if (result.allow === false) {
          allowed = false;
          return {
            allowed,
            blockedBy: hook.name,
            reason: result.reason ?? '前置钩子拒绝',
            input,
            results,
            errors,
            notes,
          };
        }
      }
      if (kind === 'pre-shutdown' && result.allow === false) {
        allowed = false;
        return {
          allowed,
          blockedBy: hook.name,
          reason: result.reason ?? '退出前钩子拒绝退出',
          input,
          results,
          errors,
          notes,
        };
      }
      if (kind === 'post-tool' && result.note) {
        notes.push(result.note);
      }
    } catch (error) {
      // info 钩子异常隔离：记录后放行，不阻断主流程
      errors.push({ name: hook.name, message: error instanceof Error ? error.message : String(error) });
    }
  }

  return { allowed, input, results, errors, notes };
}
