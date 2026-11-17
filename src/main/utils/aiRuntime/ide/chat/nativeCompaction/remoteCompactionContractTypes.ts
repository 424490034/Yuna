/**
 * 远端压缩契约类型
 *
 * 口径：契约版本、线路、失败分类与请求/响应信封均在此声明，
 * 校验与协商逻辑集中在 remoteCompactionContractCore。
 */

/** 本仓实现的契约版本 */
export const REMOTE_COMPACTION_CONTRACT_VERSION = 1;

/** 兼容的最低对端契约版本 */
export const REMOTE_COMPACTION_MIN_CONTRACT_VERSION = 1;

/** 压缩线路 */
export type RemoteCompactionLine = 'anthropic-messages' | 'responses' | 'generic';

/** 远端压缩失败分类 */
export type RemoteCompactionFailureKind =
  | 'client-error'
  | 'rate-limited'
  | 'server-error'
  | 'network-error'
  | 'timeout'
  | 'cancelled'
  | 'invalid-response'
  | 'contract-missing'
  | 'version-unsupported'
  | 'capability-mismatch'
  | 'partial-response';

/** 契约违反原因 */
export type RemoteCompactionContractReason =
  | 'contract-missing'
  | 'version-unsupported'
  | 'capability-mismatch'
  | 'partial-response';

/** 压缩处置结论 */
export type RemoteCompactionDisposition = 'proceed' | 'native' | 'local-summary' | 'error' | 'aborted';

/** 失败判定证据 */
export interface RemoteCompactionFailureEvidence {
  /** HTTP 状态码；无网络响应时为 0 */
  status?: number;
  /** 外部取消是否已触发 */
  aborted?: boolean;
  /** 是否由超时触发 */
  timedOut?: boolean;
  /** 契约校验失败原因 */
  contractReason?: RemoteCompactionContractReason;
  /** 附加说明 */
  message?: string;
}

/** 失败分类结论 */
export interface RemoteCompactionFailureClassification {
  /** 失败分类 */
  kind: RemoteCompactionFailureKind;
  /** 是否可重试 */
  retryable: boolean;
  /** 说明 */
  message: string;
}

/** 对端能力描述 */
export interface RemoteCompactionCapabilityDescriptor {
  /** 对端压缩线路 */
  line: RemoteCompactionLine;
  /** 对端支持的最低契约版本 */
  minVersion?: number;
  /** 对端支持的最高契约版本 */
  maxVersion?: number;
  /** 对端能力位 */
  capabilities?: readonly string[];
}

/** 协商入参 */
export interface RemoteCompactionNegotiationInput {
  /** 期望线路 */
  line: RemoteCompactionLine;
  /** 对端能力描述；缺省视为兼容当前版本 */
  descriptor?: RemoteCompactionCapabilityDescriptor;
  /** 本仓要求的能力位 */
  requiredCapabilities?: readonly string[];
  /** 严格模式：契约不满足时返回明确错误而非静默降级 */
  strict?: boolean;
}

/** 协商结论 */
export interface RemoteCompactionNegotiationResult {
  /** 是否协商通过 */
  negotiated: boolean;
  /** 生效线路 */
  line: RemoteCompactionLine;
  /** 生效契约版本 */
  version: number;
  /** 未通过原因 */
  reason?: RemoteCompactionContractReason;
  /** 说明 */
  message: string;
  /** 处置结论 */
  disposition: RemoteCompactionDisposition;
}

/** 请求信封 */
export interface RemoteCompactionRequestEnvelope {
  /** 契约版本 */
  version?: number;
  /** 线路 */
  line?: string;
  /** 模型标识 */
  model?: string;
  /** 待压缩项数量 */
  itemCount?: number;
  /** 保留最近 token 预算 */
  keepRecentTokens?: number;
}

/** 响应信封 */
export interface RemoteCompactionResponseEnvelope {
  /** 契约版本 */
  version?: number;
  /** 线路 */
  line?: string;
  /** 是否成功 */
  ok?: boolean;
  /** 摘要正文 */
  summary?: string;
  /** 可回放签名 */
  signature?: string;
  /** 对端失败码 */
  failure?: string;
}

/** 校验结论 */
export interface RemoteCompactionContractValidation {
  /** 是否通过 */
  ok: boolean;
  /** 失败原因 */
  reason?: RemoteCompactionContractReason;
  /** 说明 */
  message: string;
}

/** 请求校验入参 */
export interface ValidateRemoteCompactionRequestInput {
  /** 请求信封 */
  envelope: RemoteCompactionRequestEnvelope;
  /** 期望线路 */
  line: RemoteCompactionLine;
  /** 是否要求显式版本（旧线路未声明版本时默认兼容） */
  requireVersion?: boolean;
}

/** 响应校验入参 */
export interface ValidateRemoteCompactionResponseInput {
  /** 响应信封 */
  envelope: RemoteCompactionResponseEnvelope;
  /** 期望线路 */
  line?: RemoteCompactionLine;
  /** 是否要求可回放签名 */
  requireSignature?: boolean;
  /** 是否要求显式版本 */
  requireVersion?: boolean;
}

/** 处置解析入参 */
export interface ResolveRemoteCompactionDispositionInput {
  /** 协商结论 */
  negotiation: RemoteCompactionNegotiationResult;
  /** 失败分类；成功时缺省 */
  classification?: RemoteCompactionFailureClassification;
  /** 严格模式：契约类不可重试失败返回明确错误 */
  strict?: boolean;
}

/** 处置解析结论 */
export interface RemoteCompactionDispositionResult {
  /** 处置动作 */
  disposition: 'native' | 'local-summary' | 'error' | 'aborted';
  /** 是否可重试 */
  retryable: boolean;
  /** 原因 */
  reason?: RemoteCompactionFailureKind | RemoteCompactionContractReason;
  /** 说明 */
  message: string;
}
