/**
 * 远端压缩契约校验与协商
 *
 * 口径：版本/能力协商先于请求；请求与响应信封逐字段校验；
 * 失败区分可重试与不可重试；契约不满足时默认降级本地摘要。
 */
import {
  REMOTE_COMPACTION_CONTRACT_VERSION,
  REMOTE_COMPACTION_MIN_CONTRACT_VERSION,
  type RemoteCompactionContractReason,
  type RemoteCompactionContractValidation,
  type RemoteCompactionFailureClassification,
  type RemoteCompactionFailureEvidence,
  type RemoteCompactionNegotiationInput,
  type RemoteCompactionNegotiationResult,
  type RemoteCompactionDispositionResult,
  type ResolveRemoteCompactionDispositionInput,
  type ValidateRemoteCompactionRequestInput,
  type ValidateRemoteCompactionResponseInput,
} from './remoteCompactionContractTypes';

export * from './remoteCompactionContractTypes';

/** 判断版本是否落在支持窗口内 */
function isVersionSupported(version: number, minVersion: number, maxVersion: number): boolean {
  return Number.isFinite(version) && minVersion <= version && version <= maxVersion;
}

/** 按契约原因生成分类 */
function classifyContractReason(
  reason: RemoteCompactionContractReason,
  message?: string,
): RemoteCompactionFailureClassification {
  return {
    kind: reason,
    // info 半截响应多为传输截断，可重试；其余契约违例不可重试
    retryable: reason === 'partial-response',
    message: message ?? `远端压缩契约未满足（${reason}）`,
  };
}

/**
 * 失败分类
 *
 * @param evidence 失败证据
 * @returns 分类结论
 */
export function classifyRemoteCompactionFailure(
  evidence: RemoteCompactionFailureEvidence,
): RemoteCompactionFailureClassification {
  if (evidence.aborted) {
    return { kind: 'cancelled', retryable: false, message: evidence.message ?? '远端压缩已取消' };
  }
  if (evidence.timedOut) {
    return { kind: 'timeout', retryable: true, message: evidence.message ?? '远端压缩请求超时' };
  }
  if (evidence.contractReason) {
    return classifyContractReason(evidence.contractReason, evidence.message);
  }
  const status = evidence.status ?? 0;
  if (status === 429) {
    return { kind: 'rate-limited', retryable: true, message: evidence.message ?? '远端压缩被限流' };
  }
  if (status >= 500) {
    return { kind: 'server-error', retryable: true, message: evidence.message ?? '远端压缩服务端错误' };
  }
  if (status >= 400) {
    return { kind: 'client-error', retryable: false, message: evidence.message ?? '远端压缩请求被拒绝' };
  }
  if (status >= 200 && status < 300) {
    return { kind: 'invalid-response', retryable: true, message: evidence.message ?? '远端压缩响应无效' };
  }
  return { kind: 'network-error', retryable: true, message: evidence.message ?? '远端压缩网络异常' };
}

/**
 * 能力协商
 *
 * 对端未声明能力时按当前版本兼容，保证既有压缩线路行为不变。
 *
 * @param input 协商入参
 * @returns 协商结论
 */
export function negotiateRemoteCompactionContract(
  input: RemoteCompactionNegotiationInput,
): RemoteCompactionNegotiationResult {
  const version = REMOTE_COMPACTION_CONTRACT_VERSION;
  const descriptor = input.descriptor;
  if (!descriptor) {
    return {
      negotiated: true,
      line: input.line,
      version,
      message: '对端未声明契约，按当前版本兼容处理',
      disposition: 'proceed',
    };
  }
  const fail = (reason: RemoteCompactionContractReason, message: string): RemoteCompactionNegotiationResult => ({
    negotiated: false,
    line: input.line,
    version,
    reason,
    message,
    disposition: input.strict ? 'error' : 'local-summary',
  });
  if (descriptor.line !== input.line) {
    return fail('capability-mismatch', `对端线路 ${descriptor.line} 与期望线路 ${input.line} 不一致`);
  }
  const minVersion = descriptor.minVersion ?? version;
  const maxVersion = descriptor.maxVersion ?? version;
  if (!isVersionSupported(version, minVersion, maxVersion)) {
    return fail('version-unsupported', `契约版本 ${version} 不在对端窗口 ${minVersion}~${maxVersion} 内`);
  }
  const provided = new Set(descriptor.capabilities ?? []);
  const missing = (input.requiredCapabilities ?? []).filter((capability) => !provided.has(capability));
  if (missing.length > 0) {
    return fail('capability-mismatch', `对端缺少必需能力：${missing.join(',')}`);
  }
  return { negotiated: true, line: input.line, version, message: '远端压缩契约协商通过', disposition: 'proceed' };
}

/**
 * 校验请求信封
 *
 * @param input 校验入参
 * @returns 校验结论
 */
export function validateRemoteCompactionRequest(
  input: ValidateRemoteCompactionRequestInput,
): RemoteCompactionContractValidation {
  const { envelope } = input;
  if (input.requireVersion && typeof envelope.version !== 'number') {
    return { ok: false, reason: 'contract-missing', message: '请求缺少契约版本' };
  }
  if (
    typeof envelope.version === 'number' &&
    !isVersionSupported(envelope.version, REMOTE_COMPACTION_MIN_CONTRACT_VERSION, REMOTE_COMPACTION_CONTRACT_VERSION)
  ) {
    return { ok: false, reason: 'version-unsupported', message: `请求契约版本不受支持：${envelope.version}` };
  }
  if (!envelope.line) {
    return { ok: false, reason: 'contract-missing', message: '请求缺少压缩线路' };
  }
  if (envelope.line !== input.line) {
    return { ok: false, reason: 'capability-mismatch', message: `请求线路 ${envelope.line} 与期望线路 ${input.line} 不一致` };
  }
  if (!envelope.model || envelope.model.trim().length === 0) {
    return { ok: false, reason: 'contract-missing', message: '请求缺少模型标识' };
  }
  if (typeof envelope.itemCount !== 'number' || envelope.itemCount <= 0) {
    return { ok: false, reason: 'contract-missing', message: '请求缺少待压缩项' };
  }
  if (
    typeof envelope.keepRecentTokens === 'number' &&
    (!Number.isFinite(envelope.keepRecentTokens) || envelope.keepRecentTokens < 0)
  ) {
    return { ok: false, reason: 'contract-missing', message: '保留预算非法' };
  }
  return { ok: true, message: '请求契约校验通过' };
}

/**
 * 校验响应信封
 *
 * @param input 校验入参
 * @returns 校验结论
 */
export function validateRemoteCompactionResponse(
  input: ValidateRemoteCompactionResponseInput,
): RemoteCompactionContractValidation {
  const { envelope } = input;
  if (input.requireVersion && typeof envelope.version !== 'number') {
    return { ok: false, reason: 'contract-missing', message: '响应缺少契约版本' };
  }
  if (
    typeof envelope.version === 'number' &&
    !isVersionSupported(envelope.version, REMOTE_COMPACTION_MIN_CONTRACT_VERSION, REMOTE_COMPACTION_CONTRACT_VERSION)
  ) {
    return { ok: false, reason: 'version-unsupported', message: `响应契约版本不受支持：${envelope.version}` };
  }
  if (input.line && envelope.line && envelope.line !== input.line) {
    return { ok: false, reason: 'capability-mismatch', message: `响应线路 ${envelope.line} 与期望线路 ${input.line} 不一致` };
  }
  if (envelope.ok !== true) {
    return { ok: false, reason: 'partial-response', message: envelope.failure ?? '对端未返回成功状态' };
  }
  if (typeof envelope.summary !== 'string' || envelope.summary.trim().length === 0) {
    return { ok: false, reason: 'partial-response', message: '响应缺少摘要正文' };
  }
  if (input.requireSignature && (typeof envelope.signature !== 'string' || envelope.signature.length === 0)) {
    return { ok: false, reason: 'contract-missing', message: '响应缺少可回放签名' };
  }
  return { ok: true, message: '响应契约校验通过' };
}

/**
 * 解析处置结论
 *
 * @param input 处置入参
 * @returns 处置结论
 */
export function resolveRemoteCompactionDisposition(
  input: ResolveRemoteCompactionDispositionInput,
): RemoteCompactionDispositionResult {
  const { negotiation, classification } = input;
  if (negotiation.disposition === 'error') {
    return { disposition: 'error', retryable: false, reason: negotiation.reason, message: negotiation.message };
  }
  if (negotiation.disposition !== 'proceed') {
    return { disposition: 'local-summary', retryable: false, reason: negotiation.reason, message: negotiation.message };
  }
  if (!classification) {
    return { disposition: 'native', retryable: false, message: '远端压缩契约通过' };
  }
  if (classification.kind === 'cancelled') {
    return { disposition: 'aborted', retryable: false, reason: classification.kind, message: classification.message };
  }
  const strictContractFailure = input.strict === true && !classification.retryable;
  return {
    disposition: strictContractFailure ? 'error' : 'local-summary',
    retryable: classification.retryable,
    reason: classification.kind,
    message: classification.message,
  };
}
