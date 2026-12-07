/**
 * resolveActionCore — resolve/reject 工具的处置纯核心（无 IO）。
 *
 * 解析处置调用并按 apply/discard 分流：有 pending 执行器时转交执行；
 * 无 pending 时 apply 报错、discard 以空成功返回。pending 注册表由调用方
 * 通过 invoker 注入，本模块不直接依赖注册表实现。
 */

/** 处置动作类型：apply 执行暂存预览、discard 丢弃暂存预览 */
export type ResolveAction = 'apply' | 'discard';

/** resolve 调用入参 */
export interface ResolveInvocation {
  /** 处置动作 */
  action: ResolveAction;
  /** 处置原因（已 trim，且非空） */
  reason: string;
}

/** 运行选项：注入 pending 执行器与附加提示 */
export interface ResolveRunOptions {
  /** pending 执行器；缺省表示当前无 pending 预览 */
  invoker?: (input: ResolveInvocation) => Promise<unknown> | unknown;
  /** 附加提示，例如 " To submit the plan, use `propose` instead." */
  proposeHint?: string;
}

/** 运行结果：成功携带结果，失败携带错误文案 */
export type ResolveRunResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string };

/**
 * 判断是否为合法处置动作。
 * @param value 待判断值
 */
function isResolveAction(value: unknown): value is ResolveAction {
  return value === 'apply' || value === 'discard';
}

/**
 * 拼接附加提示（自动归一为单个前导空格）。
 * @param text 主体文案
 * @param proposeHint 附加提示
 */
function withProposeHint(text: string, proposeHint?: string): string {
  // info 提示为空时保持主体文案不变
  if (!proposeHint) {
    return text;
  }
  const hint = proposeHint.trim();
  if (hint.length === 0) {
    return text;
  }
  return `${text} ${hint}`;
}

/**
 * 解析 resolve 工具入参。
 * @param input 原始未知入参
 * @returns 合法时返回归一化调用（reason 已 trim），否则 undefined
 */
export function parseResolveInvocation(
  input: unknown,
): ResolveInvocation | undefined {
  // info 仅接受对象形态入参
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const record = input as Record<string, unknown>;
  // info action 必须是 apply/discard，reason 必须是字符串
  if (!isResolveAction(record.action) || typeof record.reason !== 'string') {
    return undefined;
  }
  const reason = record.reason.trim();
  // info reason trim 后必须非空
  if (reason.length === 0) {
    return undefined;
  }
  return { action: record.action, reason };
}

/**
 * 构造“无 pending 可 apply”的错误文案。
 * @param reason 处置原因（已 trim）
 * @param proposeHint 附加提示
 */
export function buildNoPendingApplyError(
  reason: string,
  proposeHint?: string,
): string {
  return withProposeHint(
    `No pending preview to apply (reason: "${reason}").`,
    proposeHint,
  );
}

/**
 * 构造“无 pending 可 reject”的空成功文案。
 * @param reason 处置原因（已 trim）
 * @param proposeHint 附加提示
 */
export function buildNothingToRejectText(
  reason: string,
  proposeHint?: string,
): string {
  return withProposeHint(
    `No pending preview to reject (reason: "${reason}"); nothing was changed.`,
    proposeHint,
  );
}

/**
 * 根据是否注入 invoker 执行处置。
 * @param rawReason 原始处置原因（内部先 trim）
 * @param action 处置动作
 * @param options 运行选项
 */
export async function runPendingResolution(
  rawReason: string,
  action: ResolveAction,
  options: ResolveRunOptions,
): Promise<ResolveRunResult> {
  const reason = rawReason.trim();
  const invocation: ResolveInvocation = { action, reason };
  // info 有 pending 执行器：直接转交并返回结果
  if (options.invoker) {
    const result = await options.invoker(invocation);
    return { ok: true, result };
  }
  // info 无 pending：apply 报错，提示改用 propose 等入口
  if (action === 'apply') {
    return {
      ok: false,
      error: buildNoPendingApplyError(reason, options.proposeHint),
    };
  }
  // info 无 pending：discard 幂等空成功
  return {
    ok: true,
    result: { text: buildNothingToRejectText(reason, options.proposeHint) },
  };
}
