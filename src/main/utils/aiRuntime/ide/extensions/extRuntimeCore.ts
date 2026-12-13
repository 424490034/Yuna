/**
 * extRuntimeCore —— 扩展运行时新 API 的上下文工厂（纯逻辑）。
 *
 * 提供 `startAsyncJob` / `startAgent` / `getContextBreakdown` 三个方法，
 * 统一做能力门禁、入参清洗与结果截断；真正的后台 job、子代理展示与
 * context breakdown 由注入的依赖承接（见 extRuntimeHost）。
 */
import type { ExtRuntimeCapability, ExtRuntimeGrant } from './extRuntimeApprovalCore';

/** 单条扩展写入子代理的消息 */
export interface ExtAgentMessage {
  /** 角色 */
  role: 'user' | 'assistant' | 'toolResult';
  /** 文本内容 */
  content: string;
}

/** 后台 job 运行上下文 */
export interface ExtAsyncJobRunContext {
  /** job id（wait/cancel/列表展示） */
  jobId: string;
  /** 取消或会话结束时中止 */
  signal: AbortSignal;
  /** 是否因会话结束而非用户取消而中止 */
  isShutdown(): boolean;
}

/** 外部 agent 运行上下文 */
export interface ExtAgentRunContext {
  /** 子代理 id（agent://<id> 与列表展示） */
  id: string;
  /** 承载本轮运行的 job id */
  jobId: string;
  /** 取消或会话结束时中止 */
  signal: AbortSignal;
  /** 是否因会话结束而中止 */
  isShutdown(): boolean;
  /** 写入子代理消息（用户/助手/工具结果） */
  append(messages: ExtAgentMessage | readonly ExtAgentMessage[]): void;
  /** 更新一行活动摘要 */
  setActivity(text: string): void;
}

/** 外部 agent 声明（下游边界：外部 agent 为一次性执行，不提供跨回合消息回调） */
export interface ExtAgentSpec {
  /** 首选 id */
  name?: string;
  /** 展示的 agent 类型 */
  agent?: string;
  /** 一行描述 */
  description?: string;
  /** 任务（写入子代理首条用户消息） */
  task?: string;
  /** 模型（仅展示） */
  model?: string;
}

/** 外部 agent 启动结果 */
export interface ExtAgentStarted {
  /** 子代理 id */
  id: string;
  /** 首轮 job id */
  jobId: string;
  /** 结束该 agent（parked，不视为终止态） */
  close(): Promise<void>;
}

/** context breakdown 视图（沿用下游分类口径） */
export interface ExtContextBreakdown {
  /** 上下文窗口 */
  contextWindow: number;
  /** 已用 token */
  usedTokens: number;
  /** 分类占用 */
  categories: ReadonlyArray<{ label: string; tokens: number }>;
  /** 自动压缩预留 */
  autoCompactBufferTokens: number;
  /** 剩余可用 */
  freeTokens: number;
}

/** 能力门禁函数 */
export type ExtRuntimeGuard = (capability: ExtRuntimeCapability) => ExtRuntimeGrant;

/** 发起后台 job 的依赖入参 */
export interface ExtRuntimeJobRequest {
  /** 归属线程 */
  threadId: string;
  /** 一行标签 */
  label: string;
  /** 运行意图（可选） */
  intent?: string;
  /** 运行体（运行上下文由承接方按真实 job 构建） */
  run(job: ExtAsyncJobRunContext): Promise<string>;
}

/** 发起外部 agent 的依赖入参 */
export interface ExtRuntimeAgentRequest {
  /** 归属线程 */
  threadId: string;
  /** agent 声明（已清洗） */
  spec: ExtAgentSpec;
  /** 运行体 */
  run(turn: ExtAgentRunContext): Promise<string>;
}

/** 扩展运行时依赖 */
export interface ExtRuntimeDeps {
  /** 归属线程 */
  threadId: string;
  /** 能力门禁 */
  guard: ExtRuntimeGuard;
  /** 注册真实后台 job，返回 job id */
  startAsyncJob(request: ExtRuntimeJobRequest): string;
  /** 注册真实外部子代理，返回启动结果 */
  startAgent(request: ExtRuntimeAgentRequest): Promise<ExtAgentStarted>;
  /** 读取真实 context breakdown */
  readContextBreakdown(threadId: string): ExtContextBreakdown | null;
}

/** 扩展运行时 API 面 */
export interface ExtensionRuntimeApi {
  /** 发起后台 job，结果以 follow-up 回到会话 */
  startAsyncJob(
    label: string,
    run: (job: ExtAsyncJobRunContext) => Promise<string>,
    options?: { intent?: string },
  ): string;
  /** 把外部运行的 agent 显示为子代理 */
  startAgent(
    spec: ExtAgentSpec,
    run: (agent: ExtAgentRunContext) => Promise<string>,
  ): Promise<ExtAgentStarted>;
  /** 读取 context breakdown */
  getContextBreakdown(): Promise<ExtContextBreakdown | undefined>;
}

/** job 标签与意图长度上限 */
const EXT_JOB_LABEL_MAX = 120;

/** 单次 job 结果保留的最大字符数 */
const EXT_JOB_RESULT_MAX = 200_000;

/** 清洗为一行无控制字符的展示文本 */
export function sanitizeExtensionJobText(text: string): string {
  let withoutControl = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    withoutControl += code < 0x20 || code === 0x7f ? ' ' : char;
  }
  return withoutControl.replace(/\s+/g, ' ').trim();
}

/** 归一 job 标签，超长截断 */
export function normalizeExtensionJobLabel(text: string): string {
  const clean = sanitizeExtensionJobText(text);
  return clean.length > EXT_JOB_LABEL_MAX ? `${clean.slice(0, EXT_JOB_LABEL_MAX - 1)}…` : clean;
}

/** 截断超长 job 结果（保留头部，尾部注明总量） */
export function capExtensionJobResult(text: string): string {
  if (text.length <= EXT_JOB_RESULT_MAX) {
    return text;
  }
  return `${text.slice(0, EXT_JOB_RESULT_MAX)}\n…（已截断，共 ${text.length} 字符）`;
}

/** 清洗 agent 可选文本字段 */
function normalizeAgentSpec(spec: ExtAgentSpec): ExtAgentSpec {
  const pick = (value: string | undefined): string | undefined => {
    if (typeof value !== 'string') {
      return undefined;
    }
    const clean = sanitizeExtensionJobText(value);
    return clean ? clean : undefined;
  };
  return {
    ...(pick(spec.name) ? { name: pick(spec.name) } : {}),
    ...(pick(spec.agent) ? { agent: pick(spec.agent) } : {}),
    ...(pick(spec.description) ? { description: pick(spec.description) } : {}),
    ...(pick(spec.task) ? { task: pick(spec.task) } : {}),
    ...(pick(spec.model) ? { model: pick(spec.model) } : {}),
  };
}

/** 校验能力，拒绝时抛错（fail-loud，供扩展感知失败原因） */
function requireCapability(guard: ExtRuntimeGuard, capability: ExtRuntimeCapability): void {
  const grant = guard(capability);
  if (!grant.granted) {
    throw new Error(`扩展运行时能力 ${capability} 未获批准（${grant.reason ?? 'unknown'}）`);
  }
}

/** 创建扩展运行时 API */
export function createExtensionRuntimeApi(deps: ExtRuntimeDeps): ExtensionRuntimeApi {
  return {
    startAsyncJob(label, run, options) {
      requireCapability(deps.guard, 'startAsyncJob');
      const cleanLabel = normalizeExtensionJobLabel(label);
      if (!cleanLabel) {
        throw new Error('startAsyncJob 需要非空标签');
      }
      const intent = options?.intent ? normalizeExtensionJobLabel(options.intent) : undefined;
      return deps.startAsyncJob({
        threadId: deps.threadId,
        label: cleanLabel,
        ...(intent ? { intent } : {}),
        run,
      });
    },
    async startAgent(spec, run) {
      requireCapability(deps.guard, 'startAgent');
      return deps.startAgent({ threadId: deps.threadId, spec: normalizeAgentSpec(spec), run });
    },
    async getContextBreakdown() {
      requireCapability(deps.guard, 'contextBreakdown');
      return deps.readContextBreakdown(deps.threadId) ?? undefined;
    },
  };
}
