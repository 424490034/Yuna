/**
 * cordisToolPolicyWaterfall — 插件工具的决策瀑布层（`tools/pre-execute` / `tools/post-execute`）。
 *
 * 职责：
 *   1. 工具本体执行前派发 `tools/pre-execute`，把 allow/deny/ask/cancel 归一为宿主裁决
 *   2. 工具执行后派发 `tools/post-execute`，把 accept/block 归一为最终结果
 *   3. ask 交宿主审批服务裁决：仅 allowed-once 放行，其余（拒绝/取消/不可用）按拒绝
 *
 * 约束：
 *   - 无运行时或无人监听时零开销直通默认决策（allow / accept）
 *   - 监听器抛错或返回非法值一律记录 warn 后回落默认决策，绝不阻断宿主工具调用
 *   - 本模块只做决策归一，不执行工具本体（工具本体由 `tools/execute` around 层包裹）
 */
import { aiLogger } from '../../../../logger';
import { getRootCtx } from './cordisRuntime';
import type { CordisToolExecuteExec, CordisToolExecuteOutcome } from './cordisToolExecuteWaterfall';

/** 前置裁决（宿主内部三态：ask 已在此收敛为 deny / cancel / allow） */
export type CordisToolPreDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'cancel' };

/** 后置裁决结果（归一为宿主结果面） */
export interface CordisToolPostResult {
  /** 是否失败 */
  isError: boolean;
  /** 成功值（可能被 accept 裁决替换） */
  value?: unknown;
  /** 失败文本（isError=true 时有效） */
  error?: string;
  /** 结果内容块（accept 更换 content 时存在，仅用于观测摘要） */
  content?: unknown[];
}

/** 审批服务最小结构契约（宿主根 ctx 上挂为 `ctx.approval`） */
interface CordisApprovalAccess {
  /** 申请一次审批 */
  request: (request: {
    /** 请求所属代理（含 session） */
    agent: { session: unknown };
    /** 工具名 */
    toolName: string;
    /** 本次调用标识 */
    callId?: string;
    /** 申请原因 */
    reason?: string;
    /** 取消信号 */
    signal?: AbortSignal;
  }) => Promise<unknown>;
}

/** 策略瀑布所需的根上下文最小面 */
interface CordisPolicyContext {
  /** 瀑布式派发（最后一位参数为最内层 next） */
  waterfall: (name: string, ...args: unknown[]) => Promise<unknown> | unknown;
  /** 事件钩子表（用于判断是否有人监听） */
  events?: { _hooks?: Record<string, unknown[]> };
  /** 宿主审批服务（未挂载时缺省） */
  approval?: CordisApprovalAccess;
  /** cordis 服务读取器（部分版本服务只经 get() 暴露） */
  get?: (name: string) => unknown;
}

/** 监听器返回的 ask 裁决（待审批服务解析） */
interface AskDecision {
  /** 裁决类型 */
  kind: 'ask';
  /** 申请原因 */
  reason?: string;
  /** 本地化展示文案（宿主审批卡优先展示） */
  displayReason?: string;
}

/** 监听器返回的前置裁决（含待解析的 ask） */
type RawPreDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string }
  | { kind: 'cancel' }
  | AskDecision;

/** 监听器返回的 accept 裁决 */
interface AcceptedDecision {
  /** 裁决类型 */
  kind: 'accept';
  /** 是否显式替换了 value（用 `in` 判定以支持 value=null） */
  replacedValue: boolean;
  /** 替换值 */
  value?: unknown;
  /** 替换内容块 */
  content?: unknown[];
}

/** 监听器返回的 block 裁决 */
interface BlockedDecision {
  /** 裁决类型 */
  kind: 'block';
  /** 拦截反馈内容块 */
  feedback: unknown[];
}

/**
 * 读取 cordis 事件上下文（未启动返回 undefined）
 *
 * @returns 派发所需的最小上下文
 */
function readCtx(): CordisPolicyContext | undefined {
  return getRootCtx() as unknown as CordisPolicyContext | undefined;
}

/**
 * 判断某事件是否有监听器
 *
 * @param ctx cordis 上下文
 * @param name 事件名
 * @returns 是否有监听器
 */
function hasListeners(ctx: CordisPolicyContext, name: string): boolean {
  const hooks = ctx.events?._hooks?.[name];
  return Array.isArray(hooks) && hooks.length > 0;
}

/**
 * 提取错误描述文本（记录日志用，保留堆栈便于定位插件监听器行号）
 *
 * @param error 异常对象
 * @returns 描述文本
 */
function describeError(error: unknown): string {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  // info 日志按单行落盘：堆栈换行压成 " | "，保留插件文件/行号供定位
  return detail.replace(/\r?\n/g, ' | ');
}

/**
 * 读取 exec.agent 上的 session（审批策略按会话生效）
 *
 * @param agent 插件可见的代理面
 * @returns session 对象；缺失 undefined
 */
function readAgentSession(agent: unknown): unknown {
  if (!agent || typeof agent !== 'object') {
    return undefined;
  }
  return (agent as { session?: unknown }).session;
}

/**
 * 读取本地化展示文案（优先 en，其次任意非空字符串）
 *
 * @param displayReason 监听器给出的多语言文案表
 * @returns 展示文案；无法提取 undefined
 */
function readDisplayReason(displayReason: unknown): string | undefined {
  if (!displayReason || typeof displayReason !== 'object') {
    return undefined;
  }
  const record = displayReason as Record<string, unknown>;
  if (typeof record.en === 'string' && record.en.trim() !== '') {
    return record.en;
  }
  for (const value of Object.values(record)) {
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
  }
  return undefined;
}

/**
 * 把监听器返回值归一为前置裁决（非法形状返回 null）
 *
 * @param raw 监听器返回值
 * @returns 归一后的裁决；非法时 null
 */
function normalizePreDecision(raw: unknown): RawPreDecision | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as { kind?: unknown; reason?: unknown; displayReason?: unknown };
  if (record.kind === 'allow') {
    return { kind: 'allow' };
  }
  if (record.kind === 'cancel') {
    return { kind: 'cancel' };
  }
  if (record.kind === 'deny') {
    const reason =
      typeof record.reason === 'string' && record.reason.trim() !== ''
        ? record.reason
        : '插件拒绝执行本次工具调用';
    return { kind: 'deny', reason };
  }
  if (record.kind === 'ask') {
    const reason =
      typeof record.reason === 'string' && record.reason.trim() !== '' ? record.reason : undefined;
    const displayReason = readDisplayReason(record.displayReason);
    return {
      kind: 'ask',
      ...(reason ? { reason } : {}),
      ...(displayReason ? { displayReason } : {}),
    };
  }
  return null;
}

/**
 * 把 ask 裁决交宿主审批服务解析
 *
 * @param ctx cordis 上下文（读取 `ctx.approval`）
 * @param exec 工具执行身份
 * @param decision ask 裁决
 * @returns 解析后的前置裁决（仅 allowed-once 放行）
 */
async function resolveAskDecision(
  ctx: CordisPolicyContext,
  exec: CordisToolExecuteExec,
  decision: AskDecision,
): Promise<CordisToolPreDecision> {
  const denyReason =
    decision.reason ?? decision.displayReason ?? `工具 "${exec.name}" 需要审批，但未获得批准`;
  // info 审批服务优先读属性，回落 cordis 服务表（部分运行时只经 get() 暴露）
  const approval = (ctx.approval ??
    (ctx.get?.('approval') as CordisApprovalAccess | undefined)) as
    | CordisApprovalAccess
    | undefined;
  // info 审批服务不可用时按 fail-closed 处理：ask 一律拒绝
  if (!approval) {
    return { kind: 'deny', reason: denyReason };
  }
  let outcome: unknown;
  try {
    outcome = await approval.request({
      agent: { session: readAgentSession(exec.agent) },
      toolName: exec.name,
      callId: exec.callId,
      ...(decision.reason ? { reason: decision.reason } : {}),
      signal: exec.signal,
    });
  } catch (error) {
    aiLogger.warn(`[cordis] tools/pre-execute approval failed: ${describeError(error)}`);
    return { kind: 'deny', reason: denyReason };
  }
  if (outcome === 'allowed-once') {
    return { kind: 'allow' };
  }
  if (outcome === 'cancelled') {
    return { kind: 'cancel' };
  }
  return { kind: 'deny', reason: denyReason };
}

/**
 * 派发 `tools/pre-execute` 瀑布，裁决本次工具调用是否继续
 *
 * @param params.exec 工具执行身份
 * @returns 前置裁决（allow / deny / cancel）
 */
export async function runCordisToolPreExecute(params: {
  exec: CordisToolExecuteExec;
}): Promise<CordisToolPreDecision> {
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, 'tools/pre-execute')) {
    return { kind: 'allow' };
  }
  let raw: unknown;
  try {
    // info 默认 next 即放行：监听器不调用 next() 时以其返回值裁决
    raw = await ctx.waterfall('tools/pre-execute', params.exec, async () => ({ kind: 'allow' }));
  } catch (error) {
    // info 监听器缺陷不阻断工具调用：记录后按默认决策放行
    aiLogger.warn(`[cordis] tools/pre-execute listener failed: ${describeError(error)}`);
    return { kind: 'allow' };
  }
  const decision = normalizePreDecision(raw);
  if (!decision) {
    aiLogger.warn('[cordis] tools/pre-execute listener returned an invalid decision; 按 allow 回落');
    return { kind: 'allow' };
  }
  if (decision.kind === 'ask') {
    return resolveAskDecision(ctx, params.exec, decision);
  }
  return decision;
}

/**
 * 把监听器返回值归一为后置裁决（非法形状返回 null）
 *
 * @param raw 监听器返回值
 * @returns 归一后的裁决；非法时 null
 */
function normalizePostDecision(
  raw: unknown,
): AcceptedDecision | BlockedDecision | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as {
    kind?: unknown;
    value?: unknown;
    content?: unknown;
    feedback?: unknown;
  };
  if (record.kind === 'accept') {
    const content = Array.isArray(record.content) ? record.content : undefined;
    return {
      kind: 'accept',
      replacedValue: 'value' in record,
      value: record.value,
      ...(content ? { content } : {}),
    };
  }
  if (record.kind === 'block') {
    return {
      kind: 'block',
      feedback: Array.isArray(record.feedback) ? record.feedback : [],
    };
  }
  return null;
}

/**
 * 读取结果内容块的文本摘要（不可提取文本时回退 JSON）
 *
 * @param content 结果内容块
 * @returns 摘要文本；无可读内容时为空串
 */
export function readCordisToolContentText(content: readonly unknown[]): string {
  const texts = content
    .map((block) =>
      block && typeof block === 'object' && typeof (block as { text?: unknown }).text === 'string'
        ? (block as { text: string }).text
        : '',
    )
    .filter((text) => text !== '');
  if (texts.length > 0) {
    return texts.join('\n');
  }
  try {
    return content.length > 0 ? JSON.stringify(content) : '';
  } catch {
    return '';
  }
}

/**
 * 把宿主执行结果归一为后置结果面
 *
 * @param result 工具执行结果
 * @returns 后置结果
 */
function toPostResult(result: CordisToolExecuteOutcome): CordisToolPostResult {
  if (result.isError) {
    return { isError: true, error: result.error?.message ?? '工具执行失败' };
  }
  return { isError: false, value: result.value };
}

/**
 * 把宿主执行结果投影为官方 `ToolExecutionResult` 形状（post-execute 监听器按此读取）
 *
 * @param result 宿主工具执行结果
 * @returns 含 content 的结果对象
 */
function buildPostExecutePayload(result: CordisToolExecuteOutcome): Record<string, unknown> {
  if (result.isError) {
    const message = result.error?.message ?? '工具执行失败';
    return {
      isError: true,
      error: result.error ?? { message },
      content: [{ type: 'text', text: message }],
    };
  }
  // info 成功结果投影文本摘要：插件常读 result.content.some(block => block.type === ...)
  let text = '';
  try {
    const serialized = JSON.stringify(result.value);
    text = typeof serialized === 'string' ? serialized.slice(0, 4000) : '';
  } catch {
    text = '';
  }
  return {
    isError: false,
    value: result.value,
    content: [{ type: 'text', text }],
  };
}

/**
 * 派发 `tools/post-execute` 瀑布，归一最终结果
 *
 * @param params.exec 工具执行身份
 * @param params.result 宿主工具执行结果
 * @returns 后置结果（block 转失败；accept 可替换 value 或 content）
 */
export async function runCordisToolPostExecute(params: {
  exec: CordisToolExecuteExec;
  result: CordisToolExecuteOutcome;
}): Promise<CordisToolPostResult> {
  const direct = toPostResult(params.result);
  const ctx = readCtx();
  if (!ctx || !hasListeners(ctx, 'tools/post-execute')) {
    return direct;
  }
  let raw: unknown;
  try {
    // info 默认 next 即接受：监听器不调用 next() 时以其返回值裁决
    raw = await ctx.waterfall(
      'tools/post-execute',
      params.exec,
      buildPostExecutePayload(params.result),
      async () => ({ kind: 'accept' }),
    );
  } catch (error) {
    // info 监听器缺陷不阻断结果返回：记录后按默认决策接受
    aiLogger.warn(`[cordis] tools/post-execute listener failed: ${describeError(error)}`);
    return direct;
  }
  const decision = normalizePostDecision(raw);
  if (!decision) {
    aiLogger.warn(
      '[cordis] tools/post-execute listener returned an invalid decision; 按 accept 回落',
    );
    return direct;
  }
  if (decision.kind === 'block') {
    const text = readCordisToolContentText(decision.feedback);
    return {
      isError: true,
      error: text !== '' ? text : '插件拦截了本次工具结果',
      content: decision.feedback,
    };
  }
  if (decision.replacedValue) {
    // info 官方契约：post-execute 不得替换失败结果的 value，违规决议按忽略处理
    if (params.result.isError) {
      aiLogger.warn('[cordis] tools/post-execute 不能用 value 替换失败结果，已忽略本次替换');
      return direct;
    }
    return { isError: false, value: decision.value };
  }
  if (decision.content && decision.content.length > 0) {
    // info content 只影响观测摘要：返回值与失败状态保持宿主原样
    return { ...direct, content: decision.content };
  }
  return direct;
}
