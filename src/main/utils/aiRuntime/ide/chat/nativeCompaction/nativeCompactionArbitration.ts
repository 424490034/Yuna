/**
 * 压缩线路仲裁（原生优先、失败回退、回退可观测）
 *
 * 口径：
 * - 能力判定支持且原生执行成功 → 采用原生压缩；
 * - 能力支持但原生失败 → 回退本地摘要，并产生**回退事件**（可观测）；
 * - 能力不支持 → 直接本地摘要（不算回退，属预期路径）；
 * - 失败可重试性与处置结论由远端压缩契约统一分类。
 */
import type { CompactionFailureKind } from './anthropicCompactionClientCore';
import {
  classifyRemoteCompactionFailure,
  negotiateRemoteCompactionContract,
  resolveRemoteCompactionDisposition,
  type RemoteCompactionDisposition,
  type RemoteCompactionFailureEvidence,
} from './remoteCompactionContractCore';

/** 压缩线路 */
export type CompactionLine = 'native' | 'local-summary';

/** 仲裁输入 */
export interface CompactionArbitrationInput {
  /** 能力判定是否支持原生压缩 */
  nativeSupported: boolean;
  /** 原生执行结论（未尝试时缺省） */
  nativeResult?: {
    /** 是否成功 */
    ok: boolean;
    /** 失败分类 */
    failure?: CompactionFailureKind;
    /** HTTP 状态码（有则参与契约分类） */
    status?: number;
  };
  /** 契约证据（超时/取消等，覆盖失败分类推断） */
  contractEvidence?: RemoteCompactionFailureEvidence;
  /** 严格模式：不可重试的契约失败返回明确错误 */
  strictContract?: boolean;
}

/** 仲裁决策 */
export interface CompactionArbitrationDecision {
  /** 采用的线路 */
  line: CompactionLine;
  /** 是否发生了回退（能力支持但原生失败） */
  fallback: boolean;
  /** 原因码 */
  reason?: 'capability-unsupported' | CompactionFailureKind;
  /** 失败是否可重试 */
  retryable: boolean;
  /** 契约处置结论 */
  disposition: RemoteCompactionDisposition;
  /** 说明 */
  message: string;
  /** 可观测事件（供 trace 记录） */
  event: {
    /** 事件类型 */
    type: 'compaction-line';
    /** 采用的线路 */
    line: CompactionLine;
    /** 是否回退 */
    fallback: boolean;
    /** 原因码 */
    reason?: string;
  };
}

/** 由既有失败码推断契约证据 */
function evidenceFromFailure(
  failure: CompactionFailureKind | undefined,
): RemoteCompactionFailureEvidence {
  switch (failure) {
    case 'rate-limited':
      return { status: 429 };
    case 'server-error':
      return { status: 500 };
    case 'client-error':
      return { status: 400 };
    case 'invalid-response':
      return { status: 200 };
    default:
      return {};
  }
}

/**
 * 仲裁压缩线路
 *
 * @param input 仲裁输入
 * @returns 仲裁决策
 */
export function arbitrateCompactionLine(
  input: CompactionArbitrationInput,
): CompactionArbitrationDecision {
  if (!input.nativeSupported) {
    return {
      line: 'local-summary',
      fallback: false,
      reason: 'capability-unsupported',
      retryable: false,
      disposition: 'local-summary',
      message: '端点不支持原生压缩，采用本地摘要',
      event: { type: 'compaction-line', line: 'local-summary', fallback: false, reason: 'capability-unsupported' },
    };
  }
  if (input.nativeResult?.ok) {
    return {
      line: 'native',
      fallback: false,
      retryable: false,
      disposition: 'native',
      message: '原生压缩成功',
      event: { type: 'compaction-line', line: 'native', fallback: false },
    };
  }
  const failure = input.nativeResult?.failure ?? 'network-error';
  const classification = classifyRemoteCompactionFailure({
    ...evidenceFromFailure(failure),
    ...(input.contractEvidence ?? {}),
  });
  const disposition = resolveRemoteCompactionDisposition({
    negotiation: negotiateRemoteCompactionContract({ line: 'generic' }),
    classification,
    ...(input.strictContract ? { strict: true } : {}),
  });
  return {
    line: 'local-summary',
    fallback: true,
    reason: failure,
    retryable: classification.retryable,
    disposition: disposition.disposition,
    message:
      disposition.disposition === 'error'
        ? `原生压缩契约失败（${classification.kind}）：${disposition.message}`
        : disposition.disposition === 'aborted'
          ? `原生压缩已取消：${disposition.message}`
          : `原生压缩失败（${failure}），回退本地摘要`,
    event: {
      type: 'compaction-line',
      line: 'local-summary',
      fallback: true,
      reason: disposition.disposition === 'error' ? classification.kind : failure,
    },
  };
}

/** 压缩回退完整记录（失败回退可观测数据源） */
export interface CompactionFallbackRecord {
  /** 记录类型（日志检索键） */
  type: 'compaction-fallback';
  /** 发生时刻 */
  at: number;
  /** 采用的线路 */
  line: CompactionLine;
  /** 回退原因码 */
  reason?: string;
  /** 失败是否可重试 */
  retryable: boolean;
  /** 契约处置结论 */
  disposition: RemoteCompactionDisposition;
  /** 说明 */
  message: string;
  /** 当前（主）模型身份 */
  main: {
    /** 厂商标识 */
    vendorId?: string;
    /** 模型 id */
    modelId: string;
    /** 协议 */
    apiProtocol: string;
  };
  /** 压缩目标身份 */
  target: {
    /** 模型 id */
    modelId: string;
    /** 协议 */
    apiProtocol: string;
    /** 是否启用了专用覆盖 */
    overridden: boolean;
    /** 是否覆盖了模型 */
    modelOverridden: boolean;
    /** 是否覆盖了协议 */
    apiOverridden: boolean;
  };
  /** 失败证据（存在时） */
  failure?: {
    /** 失败分类 */
    kind?: CompactionFailureKind;
    /** HTTP 状态码 */
    status?: number;
  };
}

/** 回退记录构造入参 */
export interface CompactionFallbackRecordInput {
  /** 线路仲裁决策 */
  decision: CompactionArbitrationDecision;
  /** 当前（主）模型身份 */
  main: CompactionFallbackRecord['main'];
  /** 压缩目标身份 */
  target: CompactionFallbackRecord['target'];
  /** 失败证据 */
  failure?: CompactionFallbackRecord['failure'];
}

/**
 * 构造压缩回退完整记录
 *
 * 仅在实际发生回退（能力支持但原生失败）时返回记录；能力不支持属预期路径，不产生回退记录。
 *
 * @param input 仲裁决策与模型身份
 * @returns 回退记录；非回退时 null
 */
export function buildCompactionFallbackRecord(
  input: CompactionFallbackRecordInput,
): CompactionFallbackRecord | null {
  if (!input.decision.fallback) {
    return null;
  }
  return {
    type: 'compaction-fallback',
    at: Date.now(),
    line: input.decision.line,
    ...(input.decision.reason ? { reason: input.decision.reason } : {}),
    retryable: input.decision.retryable,
    disposition: input.decision.disposition,
    message: input.decision.message,
    main: { ...input.main },
    target: { ...input.target },
    ...(input.failure ? { failure: { ...input.failure } } : {}),
  };
}
