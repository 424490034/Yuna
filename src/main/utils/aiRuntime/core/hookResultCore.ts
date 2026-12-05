/**
 * 钩子结果契约（稳定语义）
 *
 * 口径：
 * - 处理器可声明 ok / block / override 三种结果；ok 继续、block 阻断、override 替换；
 * - 运行时额外产生 error / timeout 两种执行态，二者只记录、不阻断主流程；
 * - 注入型附加上下文按注册顺序去重累积，阻断时整体丢弃。
 */

/** 钩子类型 */
export type HookKind = 'pre-tool' | 'post-tool' | 'session-end' | 'pre-shutdown';

/** 钩子失败策略：fail-open 仅记录并放行（默认），fail-safe 阻断前置工具调用 */
export type HookFailurePolicy = 'fail-open' | 'fail-safe';

/** 默认失败策略（与既有放行行为一致） */
export const DEFAULT_HOOK_FAILURE_POLICY: HookFailurePolicy = 'fail-open';

/** 处理器可声明的结果状态 */
export type HookVerdict = 'ok' | 'block' | 'override';

/** 单次钩子的执行状态 */
export type HookOutcomeStatus = HookVerdict | 'error' | 'timeout';

/** 默认单次钩子超时（毫秒） */
export const DEFAULT_HOOK_TIMEOUT_MS = 10_000;

/** 超时信号错误（执行器与运行时共用，便于统一归类为 timeout） */
export class HookTimeoutSignal extends Error {
  constructor(message = 'hook-timeout') {
    super(message);
    this.name = 'HookTimeoutSignal';
  }
}

/** 钩子结果（稳定契约） */
export interface HookResult {
  /** 显式结论；缺省按字段推导 */
  status?: HookVerdict;
  /** 是否阻断（等价 status='block'） */
  block?: boolean;
  /** 兼容旧字段：allow=false 等价 status='block' */
  allow?: boolean;
  /** 阻断原因 */
  reason?: string;
  /** 替换后的工具入参（前置钩子） */
  input?: unknown;
  /** 兼容旧字段：与 input 同义 */
  mutatedInput?: unknown;
  /** 替换后的工具结果（后置钩子） */
  content?: unknown;
  /** 替换后的工具结果详情（后置钩子，按对象浅合并） */
  details?: unknown;
  /** 工具结果是否失败；后置钩子只能维持/标记失败，不得把失败改回成功 */
  isError?: boolean;
  /** 注入给下一轮模型的附加上下文 */
  additionalContext?: string;
  /** 只读标注 */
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
  /** 单次执行超时（毫秒）；<=0 关闭超时，缺省使用默认值 */
  timeoutMs?: number;
}

/** 单条钩子执行记录 */
export interface HookOutcome {
  /** 钩子名 */
  name: string;
  /** 执行状态 */
  status: HookOutcomeStatus;
  /** 处理器返回的结论 */
  result?: HookResult;
  /** 阻断原因 */
  reason?: string;
  /** 异常或超时说明 */
  message?: string;
  /** 耗时（毫秒） */
  durationMs: number;
}

/** 钩子异常记录 */
export interface HookErrorRecord {
  /** 钩子名 */
  name: string;
  /** 说明 */
  message: string;
  /** error=处理器异常；timeout=执行超时 */
  kind: 'error' | 'timeout';
}

/** 执行结论 */
export interface HookRunResult {
  /** 聚合状态：block > timeout > error > override > ok */
  status: HookOutcomeStatus;
  /** 是否放行（仅 block 会置为 false） */
  allowed: boolean;
  /** 阻断钩子名 */
  blockedBy?: string;
  /** 阻断说明 */
  reason?: string;
  /** 最终入参（可能被前置钩子替换） */
  input?: unknown;
  /** 最终结果（可能被后置钩子替换） */
  content?: unknown;
  /** 替换前的原始结果引用（无替换或未提供结果时为空） */
  originalContent?: unknown;
  /** 注入的附加上下文（按注册顺序去重） */
  additionalContext: string[];
  /** 各钩子结论（兼容旧结构） */
  results: Array<{ name: string; result?: HookResult }>;
  /** 各钩子执行记录（含 error / timeout） */
  outcomes: HookOutcome[];
  /** 异常与超时（不阻断主流程） */
  errors: HookErrorRecord[];
  /** 标注信息 */
  notes: string[];
}

/**
 * 归类处理器结论
 *
 * 显式声明优先：status='ok' 时携带的 input/content 不生效，避免被误判为替换；
 * 仅缺省 status 时才按替换字段推导 override。阻断语义始终优先，保证拒绝不被替换字段绕过。
 */
export function classifyHookResult(result: HookResult): HookVerdict {
  if (result.status === 'block' || result.block === true || result.allow === false) {
    return 'block';
  }
  if (result.status === 'override') {
    return 'override';
  }
  if (result.status === 'ok') {
    return 'ok';
  }
  if (
    result.input !== undefined ||
    result.mutatedInput !== undefined ||
    result.content !== undefined ||
    result.details !== undefined ||
    result.isError !== undefined
  ) {
    return 'override';
  }
  return 'ok';
}

/** 追加去重后的附加上下文 */
export function appendHookContext(target: string[], value: string | undefined): void {
  if (typeof value !== 'string') {
    return;
  }
  const text = value.trim();
  if (!text || target.includes(text)) {
    return;
  }
  target.push(text);
}

/** 默认阻断原因 */
export function resolveDefaultBlockReason(kind: HookKind): string {
  if (kind === 'pre-tool') {
    return '前置钩子拒绝';
  }
  if (kind === 'pre-shutdown') {
    return '退出前钩子拒绝退出';
  }
  return '钩子阻断';
}

/**
 * 格式化前置钩子失败原因（保留钩子名与 error/timeout 类型，不吞掉异常信息）
 *
 * @param errors 失败记录
 * @returns 可直接展示的失败原因
 */
export function formatHookFailureReason(errors: readonly HookErrorRecord[]): string {
  const details = errors
    .map((error) => {
      const kind = error.kind === 'timeout' ? '超时' : '异常';
      return `${error.name}（${kind}：${error.message || '未知错误'}）`;
    })
    .join('；');
  return `前置钩子执行失败：${details}`;
}
