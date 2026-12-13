// info 思考关闭探测：对 dialect 未定的 openai-completions 模型并发探测 5 种关思考编码，
// info 首个「被接受且未观测到推理」的编码即缓存；forceReasoningOff 绝不探测，只用缓存。

import type { OmpThinkingProbeAttemptResult } from './thinkingProbe';

// info 关思考编码（resolved 为沿用已解析方言，其余为候选离线编码）
export type OmpThinkingOffEncoding =
  | 'resolved'
  | 'none-effort'
  | 'chat-template-thinking-false'
  | 'qwen-enable-thinking-false'
  | 'openrouter-enabled-false';

// info 候补编码（按偏好顺序；resolved 由调用方置顶）
export const OMP_THINKING_OFF_CANDIDATES: readonly OmpThinkingOffEncoding[] = [
  'none-effort',
  'chat-template-thinking-false',
  'qwen-enable-thinking-false',
  'openrouter-enabled-false',
];

// info 单次关思考探测执行器
export type OmpThinkingOffRunner = (input: {
  // info 待测关思考编码
  encoding: OmpThinkingOffEncoding;
}) => Promise<OmpThinkingProbeAttemptResult>;

// info 单次关思考探测记录
export interface OmpThinkingOffAttempt {
  // info 关思考编码
  encoding: OmpThinkingOffEncoding;
  // info 是否被端点接受
  accepted: boolean;
  // info 是否仍观测到推理
  observed: boolean;
}

// info 学习到的关思考开关与证据
export interface OmpThinkingOffCapability {
  // info 学习时间戳（epoch ms）
  checkedAt: number;
  // info 胜出编码；none 表示没有编码真正关掉推理
  encoding: OmpThinkingOffEncoding | 'none';
  // info 探测记录
  attempts: readonly OmpThinkingOffAttempt[];
  // info 有候选未完成时仅短期缓存
  partial?: boolean;
}

// info 关思考探测入参
export interface OmpThinkingOffProbeInput {
  // info 已解析关思考编码（dialect 已定时置顶）
  resolved?: OmpThinkingOffEncoding;
  // info 单次探测执行器
  runAttempt: OmpThinkingOffRunner;
}

// info 关思考门控入参
export interface OmpThinkingOffGateInput {
  // info 协议（关思考编码只适用于 openai-completions）
  api: string;
  // info 是否推理模型
  reasoning: boolean;
  // info 方言是否未验证
  dialectUnverified: boolean;
  // info 是否请求关闭思考
  disableReasoning?: boolean;
  // info 是否强制关推理（外部 scratchpad；永不探测）
  forceReasoningOff?: boolean;
}

// info 分类单次关思考探测：仅「被接受且未观测到推理」算真正关闭
function classifyOffAttempt(result: OmpThinkingProbeAttemptResult): {
  accepted: boolean;
  observed: boolean;
} {
  if (result.statusCode === 400 || result.statusCode === 422) {
    return { accepted: false, observed: false };
  }
  const accepted =
    result.statusCode === undefined ||
    (result.statusCode >= 200 && result.statusCode < 300);
  const observed =
    accepted &&
    ((result.reasoningTokens ?? 0) > 0 || result.hasThinkingBlock === true);
  return { accepted, observed };
}

// info 解析候选编码：resolved 置顶去重
export function resolveOmpThinkingOffEncodings(
  resolved?: OmpThinkingOffEncoding,
): OmpThinkingOffEncoding[] {
  if (resolved === undefined) {
    return [...OMP_THINKING_OFF_CANDIDATES];
  }
  return [
    resolved,
    ...OMP_THINKING_OFF_CANDIDATES.filter((encoding) => encoding !== resolved),
  ];
}

// info 判定是否应发起关思考探测：仅 dialect 未定的 chat-completions 关思考请求，force 时永不探测
export function shouldProbeOmpThinkingOff(input: OmpThinkingOffGateInput): boolean {
  if (input.forceReasoningOff === true) return false;
  if (!input.disableReasoning) return false;
  if (!input.reasoning) return false;
  if (input.api !== 'openai-completions') return false;
  return input.dialectUnverified === true;
}

// info 并发探测关思考编码，首个被接受且无推理观测的编码胜出；无任何完成返回 undefined
export async function runOmpThinkingOffProbe(
  input: OmpThinkingOffProbeInput,
): Promise<OmpThinkingOffCapability | undefined> {
  const encodings = resolveOmpThinkingOffEncodings(input.resolved);
  const settled = await Promise.all(
    encodings.map(async (encoding) => {
      try {
        return {
          encoding,
          outcome: 'finished' as const,
          ...classifyOffAttempt(await input.runAttempt({ encoding })),
        };
      } catch {
        return {
          encoding,
          outcome: 'inconclusive' as const,
          accepted: false,
          observed: false,
        };
      }
    }),
  );
  const attempts: OmpThinkingOffAttempt[] = [];
  let winner: OmpThinkingOffEncoding | undefined;
  let inconclusiveAhead = false;
  let sawInconclusive = false;
  settled.forEach((item) => {
    if (item.outcome === 'inconclusive') {
      sawInconclusive = true;
      if (winner === undefined) inconclusiveAhead = true;
      return;
    }
    attempts.push({
      encoding: item.encoding,
      accepted: item.accepted,
      observed: item.observed,
    });
    if (winner === undefined && item.accepted && !item.observed) {
      winner = item.encoding;
    }
  });
  if (attempts.length === 0) return undefined;
  const partial = winner === undefined ? sawInconclusive : inconclusiveAhead;
  return {
    checkedAt: Date.now(),
    encoding: winner ?? 'none',
    attempts,
    ...(partial ? { partial: true } : {}),
  };
}

// info 解析关思考行为：force 只用缓存；未验证关思考请求缓存优先、缺失则探测；其余不介入
export async function resolveOmpThinkingOff(
  input: OmpThinkingOffGateInput & {
    // info 已缓存关思考能力
    cached?: OmpThinkingOffCapability;
    // info 探测执行器（缺失时仅用缓存）
    runAttempt?: OmpThinkingOffRunner;
  },
): Promise<OmpThinkingOffCapability | undefined> {
  if (input.forceReasoningOff === true) {
    return input.cached;
  }
  if (!shouldProbeOmpThinkingOff(input)) {
    return undefined;
  }
  if (input.cached) {
    return input.cached;
  }
  if (!input.runAttempt) {
    return undefined;
  }
  return runOmpThinkingOffProbe({ runAttempt: input.runAttempt });
}
