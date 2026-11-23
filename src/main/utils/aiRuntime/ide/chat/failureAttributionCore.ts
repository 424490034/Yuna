/**
 * failureAttributionCore — 失败归因纯核心（工具 / 模型 / 环境三维）
 *
 * 归因判定顺序固定为 环境 → 工具 → 模型：
 * - 环境优先：路径缺失、权限不足、磁盘写满、网络不可达属于宿主问题，
 *   即使发生在工具调用内部也应先归环境，避免把宿主问题误判成工具缺陷；
 * - 其次工具：存在工具名，或错误文案含工具执行特征时归工具；
 * - 最后模型：由 HTTP 状态码、超时、额度、限流等信号归模型。
 * 每条归因至少给出一条可执行建议，供上层直接拼进失败输出。
 * 线索特征表集中在 failureAttributionRules，本文件只组织判定流程与对外接口。
 */

import {
  classifyProviderFailure,
  type ProviderFailureKind,
} from '../session/providerRefusalCore';
import {
  matchEnvironmentClue,
  QUOTA_PATTERN,
  RATE_LIMIT_PATTERN,
  TOOL_EXECUTION_PATTERN,
  TOOL_SUGGESTIONS,
  type EnvironmentClueRule,
} from './failureAttributionRules';

/** 失败归因维度 */
export type FailureDimension = 'tool' | 'model' | 'environment';

/** 归因结果 */
export interface FailureAttribution {
  /** 归因维度 */
  dimension: FailureDimension;
  /** 归因标签（短标识，便于统计） */
  label: string;
  /** 可读说明 */
  message: string;
  /** 修复建议（至少一条） */
  suggestions: string[];
  /** 是否可重试 */
  retryable: boolean;
  /** 置信度（0~1） */
  confidence: number;
  /** provider 失败大类（仅模型维度给出） */
  providerFailureKind?: ProviderFailureKind;
  /** 是否为内容安全拒绝（仅真实拒绝为 true） */
  refusal?: boolean;
}

/** 归因输入 */
export interface FailureAttributionInput {
  /** 错误信息 */
  message: string;
  /** 错误码（可选） */
  code?: string;
  /** 工具名（若失败发生在工具执行中） */
  toolName?: string;
  /** HTTP 状态码（若失败发生在模型请求中） */
  status?: number;
  /** 是否超时 */
  timedOut?: boolean;
  /** 是否额度不足 */
  quotaExceeded?: boolean;
  /** 运行环境线索（路径不存在 / 权限 / 超时等） */
  environmentHints?: string[];
  /** 结束原因（stop/error/aborted 等） */
  stopReason?: string;
  /** 结束明细类型（refusal/sensitive 等） */
  stopType?: string;
  /** provider 给出的拒答分类 */
  refusalCategory?: string;
}

/** 模型类失败的细分结论 */
interface ModelVerdict {
  /** 归因标签 */
  label: string;
  /** 归因说明 */
  message: string;
  /** 可执行建议 */
  suggestions: string[];
  /** 是否可重试 */
  retryable: boolean;
  /** 置信度 */
  confidence: number;
}

/** 维度中文名（供单行输出使用） */
const DIMENSION_LABELS: Record<FailureDimension, string> = {
  environment: '环境',
  tool: '工具',
  model: '模型',
};

/** 构造环境维度归因结果 */
function buildEnvironmentAttribution(
  rule: EnvironmentClueRule,
  rawMessage: string,
  confidence: number,
): FailureAttribution {
  return {
    dimension: 'environment',
    label: rule.label,
    message: rawMessage ? `${rule.message}：${rawMessage}` : rule.message,
    suggestions: [...rule.suggestions],
    retryable: rule.retryable,
    confidence,
  };
}

/** 判定模型类失败的细分结论（额度 → 超时 → 状态码 → 限流文案 → 兜底） */
function resolveModelVerdict(input: FailureAttributionInput, rawMessage: string): ModelVerdict {
  // 额度不足优先于限流：额度问题重试无意义，必须换模型或等额度恢复
  if (
    input.quotaExceeded === true ||
    QUOTA_PATTERN.test(rawMessage) ||
    QUOTA_PATTERN.test(input.code ?? '')
  ) {
    return {
      label: 'model.quota-exceeded',
      message: '模型额度不足，请求被服务端拒绝',
      suggestions: ['改用额度更充足或更小规格的模型，或等待额度恢复后再试'],
      retryable: false,
      confidence: 0.95,
    };
  }
  // 超时：可重试，但需先降低单次请求规模
  if (input.timedOut === true) {
    return {
      label: 'model.timeout',
      message: '模型请求超时，未在时限内返回',
      suggestions: ['降低单次请求规模或下调上下文长度后重试'],
      retryable: true,
      confidence: 0.9,
    };
  }
  // 状态码细分：429 限流、5xx 服务端错误、其余 4xx 客户端错误
  const status = input.status;
  if (typeof status === 'number') {
    if (status === 429) {
      return {
        label: 'model.rate-limited',
        message: '模型端点触发限流（HTTP 429）',
        suggestions: ['按指数退避等待后重试，并降低并发请求数'],
        retryable: true,
        confidence: 0.95,
      };
    }
    if (status >= 500) {
      return {
        label: 'model.server-error',
        message: `模型端点返回服务端错误（HTTP ${status}）`,
        suggestions: ['稍后重试；若持续失败请切换备用模型或端点'],
        retryable: true,
        confidence: 0.95,
      };
    }
    if (status >= 400) {
      return {
        label: 'model.client-error',
        message: `模型端点拒绝当前请求（HTTP ${status}）`,
        suggestions: ['修正请求内容（模型名、参数格式、鉴权信息）后重试'],
        retryable: false,
        confidence: 0.95,
      };
    }
  }
  // 无状态码但文案含限流特征
  if (RATE_LIMIT_PATTERN.test(rawMessage)) {
    return {
      label: 'model.rate-limited',
      message: '模型端点触发限流',
      suggestions: ['按指数退避等待后重试，并降低并发请求数'],
      retryable: true,
      confidence: 0.8,
    };
  }
  // 兜底：信号不足时归模型并给出低置信度
  return {
    label: 'model.unknown',
    message: rawMessage ? `失败原因未识别：${rawMessage}` : '失败原因未识别',
    suggestions: ['检查模型与端点配置（模型名、鉴权、代理地址）后重试'],
    retryable: true,
    confidence: 0.35,
  };
}

/**
 * 失败归因：按 环境 → 工具 → 模型 的固定顺序判定失败来源。
 * @param input 失败上下文（错误信息、错误码、工具名、状态码、超时与额度标志、环境线索）
 */
export function attributeFailure(input: FailureAttributionInput): FailureAttribution {
  const rawMessage = (input.message ?? '').trim();
  const code = (input.code ?? '').trim();
  const hints = (input.environmentHints ?? []).join(' ; ');
  // 环境线索优先：显式线索命中置信度更高，其次扫描错误码与错误文案
  const hinted = matchEnvironmentClue(hints);
  if (hinted) {
    return buildEnvironmentAttribution(hinted, rawMessage, 0.92);
  }
  const scanned = matchEnvironmentClue(`${code} ${rawMessage}`);
  if (scanned) {
    return buildEnvironmentAttribution(scanned, rawMessage, 0.85);
  }
  // 工具维度：存在工具名优先，其次扫描工具执行特征
  const toolName = (input.toolName ?? '').trim();
  if (toolName) {
    return {
      dimension: 'tool',
      label: 'tool.execution-failed',
      message: rawMessage ? `工具 ${toolName} 执行失败：${rawMessage}` : `工具 ${toolName} 执行失败`,
      suggestions: [...TOOL_SUGGESTIONS],
      retryable: true,
      confidence: 0.9,
    };
  }
  if (TOOL_EXECUTION_PATTERN.test(rawMessage)) {
    return {
      dimension: 'tool',
      label: 'tool.execution-failed',
      message: `工具执行失败：${rawMessage}`,
      suggestions: [...TOOL_SUGGESTIONS],
      retryable: true,
      confidence: 0.75,
    };
  }
  // 模型维度：先做 provider 统一分类，内容拒绝必须显式命中且有独立归因
  const providerFailure = classifyProviderFailure({
    message: rawMessage,
    ...(code ? { code } : {}),
    ...(typeof input.status === 'number' ? { status: input.status } : {}),
    ...(input.stopReason ? { stopReason: input.stopReason } : {}),
    ...(input.stopType ? { stopType: input.stopType } : {}),
    ...(input.refusalCategory ? { category: input.refusalCategory } : {}),
    ...(input.quotaExceeded === true ? { quotaExceeded: true } : {}),
  });
  if (providerFailure.kind === 'content_refusal') {
    return {
      dimension: 'model',
      label: 'model.content-refusal',
      message: providerFailure.message,
      suggestions: [...providerFailure.suggestions],
      retryable: false,
      confidence: providerFailure.confidence,
      providerFailureKind: providerFailure.kind,
      refusal: true,
    };
  }
  // 余额/额度不足统一归入既有额度标签，避免只靠文案正则漏判余额类文案
  if (providerFailure.kind === 'insufficient_balance') {
    return {
      dimension: 'model',
      label: 'model.quota-exceeded',
      message: '模型额度不足，请求被服务端拒绝',
      suggestions: ['改用额度更充足或更小规格的模型，或等待额度恢复后再试'],
      retryable: false,
      confidence: providerFailure.confidence,
      providerFailureKind: providerFailure.kind,
      refusal: false,
    };
  }
  // 其余模型失败沿用既有文案与标签，仅补充统一分类结果
  const verdict = resolveModelVerdict(input, rawMessage);
  return {
    dimension: 'model',
    label: verdict.label,
    message: verdict.message,
    suggestions: verdict.suggestions,
    retryable: verdict.retryable,
    confidence: verdict.confidence,
    providerFailureKind: providerFailure.kind,
    refusal: false,
  };
}

/** 把文本压成单行（去掉换行与连续空白） */
function toSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 格式化归因结论为单行可读文本（含维度、标签与首条建议）。
 * @param attribution 归因结果
 */
export function formatFailureAttribution(attribution: FailureAttribution): string {
  const dimensionLabel = DIMENSION_LABELS[attribution.dimension] ?? '未知';
  const suggestion = attribution.suggestions[0] ?? '请人工介入排查并补充上下文';
  const message = toSingleLine(attribution.message) || '失败原因未识别';
  return `[${dimensionLabel}·${attribution.label}] ${message}；建议：${toSingleLine(suggestion)}`;
}

// ─── 子代理失败来源标注 ───

/** 失败轮次残留的模型身份 */
export interface FailedAssistantModelInfo {
  /** 厂商标识 */
  provider?: string;
  /** 模型标识 */
  model?: string;
}

/**
 * 给子代理失败消息标注来源模型身份
 *
 * 口径：`[provider/model] 原文`；消息本身已含厂商名或无身份信息时原样返回。
 *
 * @param message 原始失败消息
 * @param source 失败轮次的模型身份
 * @param fallback 消息为空时的兜底文案
 * @returns 标注后的消息
 */
export function attributeSubagentError(
  message: string | undefined,
  source: FailedAssistantModelInfo | undefined,
  fallback = 'Subagent failed',
): string {
  const text = message?.trim() ? message : fallback;
  const provider = source?.provider?.trim() || undefined;
  const model = source?.model?.trim() || undefined;
  const identity = provider && model ? `${provider}/${model}` : (provider ?? model);
  if (!identity) {
    return text;
  }
  if (provider && text.toLowerCase().includes(provider.toLowerCase())) {
    return text;
  }
  return `[${identity}] ${text}`;
}

/**
 * 子代理失败终态的展示文本
 *
 * 口径：用户中止直接给出中止文案；其余按失败归因给出「维度 + 原因 + 建议」，保留原始错误文案。
 *
 * @param message 原始失败消息
 * @param options 中止标记与兜底文案
 * @returns 展示文本
 */
export function formatSubagentFailureDetail(
  message: string | undefined,
  options?: { aborted?: boolean; fallback?: string },
): string {
  if (options?.aborted) {
    return '已由用户中断';
  }
  const text = message?.trim();
  if (!text) {
    return options?.fallback ?? '子代理执行失败（无错误详情）';
  }
  return formatFailureAttribution(attributeFailure({ message: text }));
}
