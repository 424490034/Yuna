// info 思考能力探测接口：按协议批量尝试思考方言，命中即记录，全部拒绝则明确 rejected
// info 无凭据或传输不确定时标记 skipped，绝不返回 observed=true 的假成功

// info 用户可见思考档位
export type OmpThinkingEffort = 'low' | 'medium' | 'high';

// info 思考方言
export type OmpThinkingProbeFormat =
  | 'openai'
  | 'openrouter'
  | 'zai'
  | 'qwen'
  | 'responses'
  | 'anthropic-adaptive'
  | 'anthropic-budget'
  | 'google-level'
  | 'google-budget'
  | 'none';

// info 单次探测返回
export interface OmpThinkingProbeAttemptResult {
  // info HTTP 状态码（未拿到响应时缺省）
  statusCode?: number;
  // info 推理 token 数
  reasoningTokens?: number;
  // info 是否出现思考内容块
  hasThinkingBlock?: boolean;
}

// info 单次探测执行器（由调用方接入真实请求）
export type OmpThinkingAttemptRunner = (input: {
  // info 思考方言
  format: OmpThinkingProbeFormat;
  // info 探测档位（toggle 方言缺省）
  effort?: OmpThinkingEffort;
}) => Promise<OmpThinkingProbeAttemptResult>;

// info 探测入参
export interface OmpThinkingProbeInput {
  // info 协议族
  api: string;
  // info 目标档位（缺省 high）
  effort?: OmpThinkingEffort;
  // info 凭据门控结论（skipped 时不发起网络）
  credentialStatus?: 'ready' | 'skipped';
  // info 单次探测执行器
  runAttempt: OmpThinkingAttemptRunner;
}

// info 单次探测记录
export interface OmpThinkingProbeAttempt {
  // info 思考方言
  format: OmpThinkingProbeFormat;
  // info 档位
  effort?: OmpThinkingEffort;
  // info 是否被端点接受
  accepted: boolean;
  // info 是否观测到思考输出
  observed: boolean;
}

// info 探测结论
export interface OmpThinkingProbeResult {
  // info 结论
  status: 'ok' | 'rejected' | 'skipped';
  // info 命中的思考方言
  format?: OmpThinkingProbeFormat;
  // info 可用档位
  efforts: OmpThinkingEffort[];
  // info 是否观测到思考输出
  observed: boolean;
  // info 尝试记录
  attempts: OmpThinkingProbeAttempt[];
  // info 跳过原因
  reason?: string;
}

// info 单开关方言（只需一次探测）
const TOGGLE_FORMATS: ReadonlySet<OmpThinkingProbeFormat> = new Set([
  'zai',
  'qwen',
  'none',
]);

// info 按协议返回思考方言批次（空数组表示不支持）
export function resolveOmpThinkingProbeFormats(
  api: string,
): readonly (readonly OmpThinkingProbeFormat[])[] {
  switch (api) {
    case 'openai-completions':
      return [['openai'], ['openrouter', 'zai', 'qwen']];
    case 'openai-responses':
      return [['responses']];
    case 'anthropic-messages':
      return [['anthropic-adaptive'], ['anthropic-budget']];
    case 'google-gemini':
    case 'google-generative-ai':
      return [['google-level'], ['google-budget']];
    default:
      return [];
  }
}

// info 判断单次探测结论
export function classifyOmpThinkingProbeOutcome(
  result: OmpThinkingProbeAttemptResult,
): 'accepted' | 'rejected' | 'inconclusive' {
  if (result.statusCode === 400 || result.statusCode === 422) {
    return 'rejected';
  }
  if (
    result.statusCode !== undefined &&
    (result.statusCode < 200 || result.statusCode >= 300)
  ) {
    return 'inconclusive';
  }
  return 'accepted';
}

// info 执行一次探测并返回 attempt（异常归为不确定）
async function runOneAttempt(
  input: OmpThinkingProbeInput,
  format: OmpThinkingProbeFormat,
  effort: OmpThinkingEffort | undefined,
): Promise<{ attempt: OmpThinkingProbeAttempt; outcome: 'accepted' | 'rejected' | 'inconclusive' }> {
  try {
    const result = await input.runAttempt({ format, effort });
    const outcome = classifyOmpThinkingProbeOutcome(result);
    return {
      attempt: {
        format,
        ...(effort !== undefined ? { effort } : {}),
        accepted: outcome === 'accepted',
        observed:
          outcome === 'accepted' &&
          ((result.reasoningTokens ?? 0) > 0 || result.hasThinkingBlock === true),
      },
      outcome,
    };
  } catch {
    return {
      attempt: { format, ...(effort !== undefined ? { effort } : {}), accepted: false, observed: false },
      outcome: 'inconclusive',
    };
  }
}

// info 执行思考能力探测
export async function runOmpThinkingProbe(
  input: OmpThinkingProbeInput,
): Promise<OmpThinkingProbeResult> {
  if (input.credentialStatus === 'skipped') {
    return {
      status: 'skipped',
      efforts: [],
      observed: false,
      attempts: [],
      reason: 'missing_credentials',
    };
  }
  const batches = resolveOmpThinkingProbeFormats(input.api);
  if (batches.length === 0) {
    return {
      status: 'skipped',
      efforts: [],
      observed: false,
      attempts: [],
      reason: 'unsupported_api',
    };
  }

  const attempts: OmpThinkingProbeAttempt[] = [];
  let sawInconclusive = false;
  const requestedEffort: OmpThinkingEffort = input.effort ?? 'high';

  for (const formats of batches) {
    for (const format of formats) {
      const effort = TOGGLE_FORMATS.has(format) ? undefined : requestedEffort;
      const { attempt, outcome } = await runOneAttempt(input, format, effort);
      attempts.push(attempt);
      if (outcome === 'accepted') {
        return {
          status: 'ok',
          format,
          efforts: effort ? [effort] : ['low', 'medium', 'high'],
          observed: attempt.observed,
          attempts,
        };
      }
      if (outcome === 'inconclusive') {
        sawInconclusive = true;
      }
    }
  }

  if (sawInconclusive) {
    return {
      status: 'skipped',
      efforts: [],
      observed: false,
      attempts,
      reason: 'probe_inconclusive',
    };
  }
  return { status: 'rejected', efforts: [], observed: false, attempts };
}
