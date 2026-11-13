/**
 * Gemini 分段长解码核心（续段拼接 + 跨段用量汇总）
 *
 * 口径：
 * - 长输出被上游拆成多段时，段末以 `finishReason: CONTINUATION` + `continuationToken` 标记；
 * - 带 token 的段尾块不再透出结束态，由续请求拼接下一段，消费方只看到一次生成；
 * - 无 token 的 CONTINUATION 原样透出并结束生成，由停止原因映射为长度截断；
 * - 续段请求失败时按次数重试，避免整段生成重建；
 * - 从第二段起用量按请求累加，`contextTokenCount` 取最新段自身总量。
 */

/** 每段续请求的最大尝试次数 */
export const CONTINUATION_MAX_ATTEMPTS = 4;

/** Gemini 分段结束标记 */
export const GOOGLE_CONTINUATION_FINISH = 'CONTINUATION';

/** 单段用量元数据 */
export interface GoogleUsageMetadata {
  /** 输入 token 数 */
  promptTokenCount?: number;
  /** 候选输出 token 数 */
  candidatesTokenCount?: number;
  /** 思考 token 数 */
  thoughtsTokenCount?: number;
  /** 单段总量 */
  totalTokenCount?: number;
  /** 命中缓存的输入 token 数 */
  cachedContentTokenCount?: number;
  /** 最新段自身上下文总量（跨段汇总时写入） */
  contextTokenCount?: number;
}

/** 单个候选的结束信息 */
export interface GoogleContinuationCandidate {
  /** 段末结束原因 */
  finishReason?: string;
  /** 续段令牌 */
  continuationToken?: string;
}

/** 单块响应视图 */
export interface GoogleContinuationResponse {
  /** 候选列表 */
  candidates?: GoogleContinuationCandidate[];
  /** 用量元数据 */
  usageMetadata?: GoogleUsageMetadata;
}

/** 分段流拼接入参 */
export interface FollowGoogleContinuationsInput<C> {
  /** 首段分块流 */
  firstSegment: AsyncIterable<C>;
  /** 从分块提取响应视图 */
  responseOf: (chunk: C) => GoogleContinuationResponse | undefined;
  /** 以续段令牌重新发起同一请求 */
  resume: (continuationToken: string) => Promise<AsyncIterable<C>>;
  /** 续段请求最大尝试次数（缺省取常量） */
  maxAttempts?: number;
}

/** 参与跨段累加的用量字段（上下文总量由最新段单独确定，不累加） */
const USAGE_COUNTS = [
  'promptTokenCount',
  'candidatesTokenCount',
  'thoughtsTokenCount',
  'totalTokenCount',
  'cachedContentTokenCount',
] as const;

/**
 * 汇总相邻两段的用量
 *
 * @param earlier 此前各段累计用量
 * @param segment 当前段用量
 * @returns 累加后的用量，`contextTokenCount` 为当前段自身总量
 */
export function addGoogleUsage(
  earlier: GoogleUsageMetadata,
  segment: GoogleUsageMetadata,
): GoogleUsageMetadata {
  const sum: GoogleUsageMetadata = { ...segment };
  for (const key of USAGE_COUNTS) {
    const left = earlier[key];
    const right = segment[key];
    if (left !== undefined || right !== undefined) {
      sum[key] = (left ?? 0) + (right ?? 0);
    }
  }
  // info 部分分块缺总量时，按段内各部分求和回退
  const segmentTotal =
    segment.totalTokenCount ||
    (segment.promptTokenCount ?? 0) +
      (segment.candidatesTokenCount ?? 0) +
      (segment.thoughtsTokenCount ?? 0);
  if (segmentTotal > 0) {
    sum.contextTokenCount = segmentTotal;
  }
  return sum;
}

/**
 * 读取响应中的续段令牌（仅段末 CONTINUATION 且带 token 时返回）
 *
 * @param response 响应视图
 * @returns 续段令牌
 */
export function readGoogleContinuationToken(
  response: GoogleContinuationResponse | undefined,
): string | undefined {
  const candidate = response?.candidates?.[0];
  if (candidate?.finishReason !== GOOGLE_CONTINUATION_FINISH) {
    return undefined;
  }
  const token = candidate.continuationToken;
  return typeof token === 'string' && token.length > 0 ? token : undefined;
}

/**
 * 以固定次数重试续段请求
 *
 * @param resume 续段请求
 * @param continuationToken 续段令牌
 * @param maxAttempts 最大尝试次数
 * @returns 续段分块流
 */
async function resumeSegment<C>(
  resume: (continuationToken: string) => Promise<AsyncIterable<C>>,
  continuationToken: string,
  maxAttempts: number,
): Promise<AsyncIterable<C>> {
  let lastError: unknown;
  for (let attempt = 0; attempt < Math.max(1, maxAttempts); attempt += 1) {
    try {
      return await resume(continuationToken);
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new Error('Gemini 续段请求失败');
}

/**
 * 将分段生成拼接为一个连续分块流
 *
 * @param input 拼接入参
 * @yields 透传给消费方的分块
 */
export async function* followGoogleContinuations<C>(
  input: FollowGoogleContinuationsInput<C>,
): AsyncGenerator<C, void, undefined> {
  const maxAttempts = input.maxAttempts ?? CONTINUATION_MAX_ATTEMPTS;
  let segment: AsyncIterable<C> | undefined = input.firstSegment;
  // info 未发生续段时保持上游原始用量
  let earlierUsage: GoogleUsageMetadata | undefined;
  while (segment) {
    let continuationToken: string | undefined;
    let segmentUsage: GoogleUsageMetadata | undefined;
    for await (const chunk of segment) {
      const response = input.responseOf(chunk);
      const candidate = response?.candidates?.[0];
      // info 带 token 的段尾块不透出结束态，下一段紧随其后
      if (candidate?.finishReason === GOOGLE_CONTINUATION_FINISH && candidate.continuationToken) {
        continuationToken = candidate.continuationToken;
        candidate.finishReason = undefined;
      }
      if (response?.usageMetadata) {
        segmentUsage = response.usageMetadata;
        if (earlierUsage) {
          response.usageMetadata = addGoogleUsage(earlierUsage, segmentUsage);
        }
      }
      yield chunk;
    }
    segment = undefined;
    if (continuationToken) {
      earlierUsage = addGoogleUsage(earlierUsage ?? {}, segmentUsage ?? {});
      segment = await resumeSegment(input.resume, continuationToken, maxAttempts);
    }
  }
}
