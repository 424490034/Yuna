/**
 * Antigravity 请求信封核心
 *
 * 口径：
 * - 把标准 Gemini 请求体映射进 Cloud Code Assist 信封（model/project/request）；
 * - request 内保留全部原始字段（未知字段透传），只补齐 sessionId 与 labels；
 * - 会话级 identity 跨请求稳定：agentId/trajectoryId/sessionId 只生成一次，
 *   step 单调递增（上下文压缩后也不回退），request_id 按请求序号递增。
 */

import { randomBytes, randomUUID } from 'node:crypto';

/** 会话级信封状态（调用方按会话保存并回填） */
export interface AntigravityEnvelopeState {
  /** 会话 agent id（同时作为 cascade_id / root_cascade_id） */
  agentId?: string;
  /** 轨迹 id */
  trajectoryId?: string;
  /** 有符号十进制会话 id */
  sessionId?: string;
  /** 最近一次请求步号（单调递增） */
  stepIndex?: number;
  /** 已构建的信封数量（request_id 后缀） */
  requestCount?: number;
  /** 上一轮响应 id（labels.last_execution_id） */
  lastExecutionId?: string;
}

/** 信封构建参数 */
export interface BuildAntigravityEnvelopeParams {
  /** 标准 Gemini 请求体 */
  body: Record<string, unknown>;
  /** 目标模型 id */
  modelId: string;
  /** Cloud Code Assist 项目 id */
  projectId: string;
  /** 会话状态 */
  state: AntigravityEnvelopeState;
  /** 请求时间戳（毫秒，测试可注入） */
  now?: number;
  /** 可选 model_enum 标签 */
  modelEnum?: string;
  /** 是否 Claude 模型（用 Claude 用量标签） */
  isClaudeModel?: boolean;
  /** 是否非 Gemini 模型（缺省跟随 isClaudeModel） */
  isNonGeminiModel?: boolean;
  /** 是否图片生成模型 */
  isImageModel?: boolean;
}

/** 信封构建结论 */
export interface AntigravityEnvelopeResult {
  /** 完整请求信封 */
  envelope: Record<string, unknown>;
  /** 推进后的会话状态 */
  state: AntigravityEnvelopeState;
  /** 结构化请求 id */
  requestId: string;
  /** 会话 id */
  sessionId: string;
}

/** 创建空会话状态 */
export function createAntigravityEnvelopeState(): AntigravityEnvelopeState {
  return { stepIndex: 0, requestCount: 0 };
}

/** 生成有符号十进制会话 id（负号 + 十进制数字） */
function randomSignedDecimalSessionId(): string {
  const value = BigInt(`0x${randomBytes(8).toString('hex')}`);
  const decimal = (value % 9_000_000_000_000_000n) + 1_000_000_000_000_000n;
  return `-${decimal.toString()}`;
}

/** 是否为普通对象（非数组、非 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 构造按字母序排列的 labels */
function buildLabels(params: {
  agentId: string;
  trajectoryId: string;
  step: number;
  requestIndex: number;
  modelEnum?: string;
  isClaudeModel: boolean;
  isNonGeminiModel: boolean;
  lastExecutionId?: string;
}): Record<string, string> {
  const labels: Record<string, string> = {};
  labels.cascade_id = params.agentId;
  if (params.lastExecutionId) labels.last_execution_id = params.lastExecutionId;
  labels.last_step_index = String(params.step - 1);
  if (params.modelEnum) labels.model_enum = params.modelEnum;
  labels.request_id = `${params.trajectoryId}-${params.requestIndex}`;
  labels.root_cascade_id = params.agentId;
  labels.trajectory_id = params.trajectoryId;
  labels.used_claude = String(params.isClaudeModel);
  labels.used_claude_conservative = String(params.isClaudeModel);
  labels.used_non_gemini_model = String(params.isNonGeminiModel);
  return labels;
}

/**
 * 构建 Antigravity 请求信封并推进会话状态
 *
 * @param params 构建参数
 * @returns 信封、推进后的状态与结构 id
 */
export function buildAntigravityEnvelope(
  params: BuildAntigravityEnvelopeParams,
): AntigravityEnvelopeResult {
  const contents = Array.isArray(params.body.contents) ? params.body.contents : [];
  const contextSteps = Math.max(1, contents.length);
  const previousStep = params.state.stepIndex ?? 0;
  const step = Math.max(contextSteps, previousStep + 1);
  const requestIndex = params.state.requestCount ?? 0;

  const agentId = params.state.agentId ?? randomUUID();
  const trajectoryId = params.state.trajectoryId ?? randomUUID();
  const sessionId = params.state.sessionId ?? randomSignedDecimalSessionId();
  const now = params.now ?? Date.now();
  const requestId = `agent/${agentId}/${now}/${trajectoryId}/${step}`;
  const isClaudeModel = params.isClaudeModel === true;
  const isNonGeminiModel = params.isNonGeminiModel ?? isClaudeModel;

  // info 先全量透传原始 Gemini 字段，再覆盖信封字段，未知扩展字段不会丢失
  const request: Record<string, unknown> = { ...params.body };
  request.contents = contents;
  request.generationConfig = isPlainRecord(params.body.generationConfig)
    ? params.body.generationConfig
    : {};
  request.sessionId = sessionId;
  request.labels = buildLabels({
    agentId,
    trajectoryId,
    step,
    requestIndex,
    modelEnum: params.modelEnum,
    isClaudeModel,
    isNonGeminiModel,
    lastExecutionId: params.state.lastExecutionId,
  });

  const envelope: Record<string, unknown> = {
    model: params.modelId,
    userAgent: 'antigravity',
    requestType: params.isImageModel === true ? 'image_gen' : 'agent',
    project: params.projectId,
    requestId,
    request,
  };

  return {
    envelope,
    state: {
      ...params.state,
      agentId,
      trajectoryId,
      sessionId,
      stepIndex: step,
      requestCount: requestIndex + 1,
    },
    requestId,
    sessionId,
  };
}
