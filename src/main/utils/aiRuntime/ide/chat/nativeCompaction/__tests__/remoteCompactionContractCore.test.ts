/**
 * 远端压缩契约单测
 *
 * 覆盖：契约缺失、版本不符、能力不符、超时、取消、半截响应与重试分类。
 */
import {
  REMOTE_COMPACTION_CONTRACT_VERSION,
  classifyRemoteCompactionFailure,
  negotiateRemoteCompactionContract,
  resolveRemoteCompactionDisposition,
  validateRemoteCompactionRequest,
  validateRemoteCompactionResponse,
} from '../remoteCompactionContractCore';

describe('远端压缩契约 · 请求校验', () => {
  it('完整请求通过校验', () => {
    const result = validateRemoteCompactionRequest({
      envelope: { version: REMOTE_COMPACTION_CONTRACT_VERSION, line: 'responses', model: 'gpt-5', itemCount: 3 },
      line: 'responses',
    });
    expect(result.ok).toBe(true);
  });

  it('严格模式缺少版本判契约缺失', () => {
    const result = validateRemoteCompactionRequest({
      envelope: { line: 'responses', model: 'gpt-5', itemCount: 1 },
      line: 'responses',
      requireVersion: true,
    });
    expect(result).toMatchObject({ ok: false, reason: 'contract-missing' });
  });

  it('版本越界判版本不符', () => {
    const result = validateRemoteCompactionRequest({
      envelope: { version: REMOTE_COMPACTION_CONTRACT_VERSION + 1, line: 'responses', model: 'gpt-5', itemCount: 1 },
      line: 'responses',
    });
    expect(result).toMatchObject({ ok: false, reason: 'version-unsupported' });
  });

  it('线路不一致判能力不符', () => {
    const result = validateRemoteCompactionRequest({
      envelope: { line: 'anthropic-messages', model: 'claude', itemCount: 1 },
      line: 'responses',
    });
    expect(result).toMatchObject({ ok: false, reason: 'capability-mismatch' });
  });

  it('缺少待压缩项判契约缺失', () => {
    const result = validateRemoteCompactionRequest({
      envelope: { line: 'responses', model: 'gpt-5', itemCount: 0 },
      line: 'responses',
    });
    expect(result).toMatchObject({ ok: false, reason: 'contract-missing' });
  });
});

describe('远端压缩契约 · 响应校验', () => {
  it('带摘要与签名通过校验', () => {
    const result = validateRemoteCompactionResponse({
      envelope: { ok: true, summary: '摘要', signature: 'sig-1' },
      requireSignature: true,
    });
    expect(result.ok).toBe(true);
  });

  it('缺少摘要判半截响应', () => {
    const result = validateRemoteCompactionResponse({
      envelope: { ok: true, signature: 'sig-1' },
    });
    expect(result).toMatchObject({ ok: false, reason: 'partial-response' });
  });

  it('缺少签名判契约缺失', () => {
    const result = validateRemoteCompactionResponse({
      envelope: { ok: true, summary: '摘要' },
      requireSignature: true,
    });
    expect(result).toMatchObject({ ok: false, reason: 'contract-missing' });
  });

  it('响应版本低于最低支持判版本不符', () => {
    const result = validateRemoteCompactionResponse({
      envelope: { version: 0, ok: true, summary: '摘要', signature: 'sig-1' },
    });
    expect(result).toMatchObject({ ok: false, reason: 'version-unsupported' });
  });
});

describe('远端压缩契约 · 能力协商', () => {
  it('对端未声明契约时按当前版本兼容', () => {
    const result = negotiateRemoteCompactionContract({ line: 'anthropic-messages' });
    expect(result).toMatchObject({
      negotiated: true,
      version: REMOTE_COMPACTION_CONTRACT_VERSION,
      disposition: 'proceed',
    });
  });

  it('对端版本窗口不含当前版本时协商失败并降级', () => {
    const result = negotiateRemoteCompactionContract({
      line: 'responses',
      descriptor: { line: 'responses', minVersion: REMOTE_COMPACTION_CONTRACT_VERSION + 1 },
    });
    expect(result).toMatchObject({ negotiated: false, reason: 'version-unsupported', disposition: 'local-summary' });
  });

  it('严格模式协商失败返回明确错误', () => {
    const result = negotiateRemoteCompactionContract({
      line: 'responses',
      descriptor: { line: 'responses', maxVersion: REMOTE_COMPACTION_CONTRACT_VERSION - 1 },
      strict: true,
    });
    expect(result).toMatchObject({ negotiated: false, disposition: 'error' });
  });

  it('缺少必需能力时判能力不符', () => {
    const result = negotiateRemoteCompactionContract({
      line: 'responses',
      descriptor: { line: 'responses', capabilities: ['summary'] },
      requiredCapabilities: ['summary', 'signature'],
    });
    expect(result).toMatchObject({ negotiated: false, reason: 'capability-mismatch' });
  });
});

describe('远端压缩契约 · 失败分类', () => {
  it('超时归为可重试', () => {
    const result = classifyRemoteCompactionFailure({ timedOut: true });
    expect(result).toMatchObject({ kind: 'timeout', retryable: true });
  });

  it('取消归为不可重试', () => {
    const result = classifyRemoteCompactionFailure({ aborted: true });
    expect(result).toMatchObject({ kind: 'cancelled', retryable: false });
  });

  it('限流与服务端错误可重试', () => {
    expect(classifyRemoteCompactionFailure({ status: 429 })).toMatchObject({ kind: 'rate-limited', retryable: true });
    expect(classifyRemoteCompactionFailure({ status: 503 })).toMatchObject({ kind: 'server-error', retryable: true });
  });

  it('客户端错误不可重试', () => {
    expect(classifyRemoteCompactionFailure({ status: 400 })).toMatchObject({ kind: 'client-error', retryable: false });
  });

  it('网络异常无状态码时可重试', () => {
    expect(classifyRemoteCompactionFailure({})).toMatchObject({ kind: 'network-error', retryable: true });
  });

  it('半截响应可重试，其余契约违例不可重试', () => {
    expect(classifyRemoteCompactionFailure({ contractReason: 'partial-response' })).toMatchObject({
      kind: 'partial-response',
      retryable: true,
    });
    expect(classifyRemoteCompactionFailure({ contractReason: 'contract-missing' })).toMatchObject({
      kind: 'contract-missing',
      retryable: false,
    });
  });
});

describe('远端压缩契约 · 处置结论', () => {
  const negotiated = negotiateRemoteCompactionContract({ line: 'responses' });

  it('契约通过且无失败时采用原生线路', () => {
    expect(resolveRemoteCompactionDisposition({ negotiation: negotiated })).toMatchObject({
      disposition: 'native',
      retryable: false,
    });
  });

  it('可重试失败降级本地摘要且保持可重试', () => {
    const result = resolveRemoteCompactionDisposition({
      negotiation: negotiated,
      classification: classifyRemoteCompactionFailure({ timedOut: true }),
      strict: true,
    });
    expect(result).toMatchObject({ disposition: 'local-summary', retryable: true });
  });

  it('严格模式下不可重试契约失败返回明确错误', () => {
    const result = resolveRemoteCompactionDisposition({
      negotiation: negotiated,
      classification: classifyRemoteCompactionFailure({ contractReason: 'version-unsupported' }),
      strict: true,
    });
    expect(result).toMatchObject({ disposition: 'error', retryable: false });
  });

  it('取消返回中止处置', () => {
    const result = resolveRemoteCompactionDisposition({
      negotiation: negotiated,
      classification: classifyRemoteCompactionFailure({ aborted: true }),
    });
    expect(result).toMatchObject({ disposition: 'aborted', retryable: false });
  });
});
