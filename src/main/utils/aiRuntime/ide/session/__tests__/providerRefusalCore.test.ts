/**
 * providerRefusalCore 单测：分类矩阵、误判防护、重试门控与标记载荷往返。
 */

import { classifyProviderFailure, shouldBlockSameModelRetry } from '../providerRefusalCore';
import {
  buildProviderRefusalRecord,
  isProviderRefusalEntry,
  PROVIDER_REFUSAL_ENTRY_TYPE,
  PROVIDER_REFUSAL_ENTRY_VERSION,
  readProviderRefusalRecord,
} from '../providerRefusalRecordCore';

describe('classifyProviderFailure 分类矩阵', () => {
  it('显式 refusal 结束明细归为内容拒绝', () => {
    const result = classifyProviderFailure({
      message: 'request stopped',
      stopReason: 'error',
      stopType: 'refusal',
      category: 'reasoning_extraction',
    });
    expect(result.kind).toBe('content_refusal');
    expect(result.isRefusal).toBe(true);
    expect(result.retryable).toBe(false);
    expect(result.category).toBe('reasoning_extraction');
  });

  it('仅给出 reasoning_extraction 分类也归为内容拒绝并带本地交接建议', () => {
    const result = classifyProviderFailure({
      message: 'stopped during reasoning',
      category: 'reasoning_extraction',
    });
    expect(result.kind).toBe('content_refusal');
    expect(result.isRefusal).toBe(true);
    expect(result.retryable).toBe(false);
    expect(result.category).toBe('reasoning_extraction');
    expect(result.suggestions.join(' ')).toContain('本地交接');
  });

  it('sensitive 结束明细归为内容拒绝', () => {
    const result = classifyProviderFailure({ stopType: 'sensitive' });
    expect(result.kind).toBe('content_refusal');
    expect(result.isRefusal).toBe(true);
  });

  it('强内容安全文案归为内容拒绝', () => {
    const result = classifyProviderFailure({
      message: 'blocked by content policy violation',
    });
    expect(result.kind).toBe('content_refusal');
    expect(result.isRefusal).toBe(true);
  });

  it('429 归为限流且可重试', () => {
    const result = classifyProviderFailure({ message: 'rate limited', status: 429 });
    expect(result.kind).toBe('rate_limit');
    expect(result.isRefusal).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.usageLimit).toBe(false);
  });

  it('限流文案无状态码时归为限流', () => {
    const result = classifyProviderFailure({ message: 'too many requests' });
    expect(result.kind).toBe('rate_limit');
    expect(result.isRefusal).toBe(false);
  });

  it('401 归为鉴权失败且不可重试', () => {
    const result = classifyProviderFailure({ message: 'unauthorized', status: 401 });
    expect(result.kind).toBe('auth_failure');
    expect(result.isRefusal).toBe(false);
    expect(result.retryable).toBe(false);
  });

  it('invalid api key 文案归为鉴权失败', () => {
    const result = classifyProviderFailure({ message: 'Invalid API key provided' });
    expect(result.kind).toBe('auth_failure');
    expect(result.isRefusal).toBe(false);
  });

  it('余额不足文案归为额度不足且不可重试', () => {
    const result = classifyProviderFailure({ message: 'insufficient balance' });
    expect(result.kind).toBe('insufficient_balance');
    expect(result.isRefusal).toBe(false);
    expect(result.usageLimit).toBe(true);
    expect(result.retryable).toBe(false);
  });

  it('显式额度标志归为额度不足', () => {
    const result = classifyProviderFailure({ message: 'x', quotaExceeded: true });
    expect(result.kind).toBe('insufficient_balance');
    expect(result.usageLimit).toBe(true);
  });

  it('未知错误归为 unknown 且不是拒绝', () => {
    const result = classifyProviderFailure({ message: 'unexpected failure' });
    expect(result.kind).toBe('unknown');
    expect(result.isRefusal).toBe(false);
    expect(result.retryable).toBe(false);
  });
});

describe('classifyProviderFailure 误判防护', () => {
  it('connection refused 不得判为内容拒绝', () => {
    const result = classifyProviderFailure({
      message: 'ECONNREFUSED: connection refused',
    });
    expect(result.kind).not.toBe('content_refusal');
    expect(result.isRefusal).toBe(false);
  });

  it('普通 400 无效请求不得判为拒绝', () => {
    const result = classifyProviderFailure({ message: 'invalid request payload', status: 400 });
    expect(result.kind).toBe('unknown');
    expect(result.isRefusal).toBe(false);
  });

  it('500 服务端错误不得判为拒绝或限流', () => {
    const result = classifyProviderFailure({
      message: 'internal server error',
      status: 500,
    });
    expect(result.kind).toBe('unknown');
    expect(result.isRefusal).toBe(false);
  });

  it('宿主权限问题不得判为鉴权失败', () => {
    const result = classifyProviderFailure({ message: 'EACCES: permission denied' });
    expect(result.kind).not.toBe('auth_failure');
    expect(result.isRefusal).toBe(false);
  });

  it('裸 refused 文案不得判为拒绝', () => {
    const result = classifyProviderFailure({ message: 'server refused the connection' });
    expect(result.isRefusal).toBe(false);
  });
});

describe('shouldBlockSameModelRetry 重试门控', () => {
  it('内容拒绝禁止同模型重跑', () => {
    expect(shouldBlockSameModelRetry(classifyProviderFailure({ stopType: 'refusal' }))).toBe(true);
  });

  it('鉴权失败禁止同模型重跑', () => {
    expect(shouldBlockSameModelRetry(classifyProviderFailure({ status: 401 }))).toBe(true);
  });

  it('余额不足禁止同模型重跑', () => {
    expect(
      shouldBlockSameModelRetry(classifyProviderFailure({ message: 'insufficient balance' })),
    ).toBe(true);
  });

  it('限流允许同模型退避重试', () => {
    expect(shouldBlockSameModelRetry(classifyProviderFailure({ status: 429 }))).toBe(false);
  });

  it('未知错误不额外否决重跑', () => {
    expect(shouldBlockSameModelRetry(classifyProviderFailure({ message: 'boom' }))).toBe(false);
  });
});

describe('会话拒绝标记载荷', () => {
  it('真实拒绝构建带类型与版本的标记', () => {
    const record = buildProviderRefusalRecord({
      message: 'blocked by content policy',
      provider: 'openai',
      model: 'gpt-x',
      stopReason: 'error',
      stopType: 'refusal',
      category: 'safety',
      timestamp: 123,
    });
    expect(record).not.toBeNull();
    expect(record?.type).toBe(PROVIDER_REFUSAL_ENTRY_TYPE);
    expect(record?.version).toBe(PROVIDER_REFUSAL_ENTRY_VERSION);
    expect(record?.isRefusal).toBe(true);
    expect(record?.provider).toBe('openai');
    expect(record?.model).toBe('gpt-x');
    expect(record?.category).toBe('safety');
    expect(record?.timestamp).toBe(123);
  });

  it('普通错误不构建标记', () => {
    expect(buildProviderRefusalRecord({ message: 'unknown failure' })).toBeNull();
    expect(buildProviderRefusalRecord({ status: 429 })).toBeNull();
    expect(buildProviderRefusalRecord({ message: 'invalid api key' })).toBeNull();
  });

  it('合法标记可原样读回', () => {
    const record = buildProviderRefusalRecord({
      stopType: 'sensitive',
      provider: 'anthropic',
      model: 'claude-x',
      timestamp: 456,
    });
    expect(record).not.toBeNull();
    expect(readProviderRefusalRecord(record)).toEqual(record);
  });

  it('畸形载荷与错误版本返回 null', () => {
    expect(readProviderRefusalRecord(null)).toBeNull();
    expect(readProviderRefusalRecord('provider_refusal')).toBeNull();
    expect(
      readProviderRefusalRecord({
        type: PROVIDER_REFUSAL_ENTRY_TYPE,
        version: 99,
        isRefusal: true,
        kind: 'content_refusal',
        label: 'provider.content-refusal',
        message: 'x',
        retryable: false,
        usageLimit: false,
        timestamp: 1,
      }),
    ).toBeNull();
  });

  it('仅 custom 条目可识别为拒绝标记', () => {
    const data = buildProviderRefusalRecord({ stopType: 'refusal' });
    expect(isProviderRefusalEntry({ kind: 'custom', data })).toBe(true);
    expect(isProviderRefusalEntry({ kind: 'message', data })).toBe(false);
    expect(isProviderRefusalEntry({ kind: 'custom', data: { type: 'other' } })).toBe(false);
  });
});

describe('签名内容拒绝分类（P0-04）', () => {
  it('Anthropic 400 签名拒绝优先于余额不足', () => {
    const result = classifyProviderFailure({
      api: 'anthropic-messages',
      status: 400,
      quotaExceeded: true,
      message: '400 compaction_content_mismatch; quota exceeded',
    });
    expect(result.kind).toBe('signed_content_rejection');
    expect(result.label).toBe('provider.signed-content-rejection');
    expect(result.retryable).toBe(false);
    expect(result.usageLimit).toBe(false);
    expect(result.isRefusal).toBe(false);
  });

  it('签名拒绝阻止同模型重试', () => {
    const result = classifyProviderFailure({
      api: 'anthropic-messages',
      status: 400,
      message: '400 immutable latest thinking cannot be modified',
    });
    expect(shouldBlockSameModelRetry(result)).toBe(true);
  });

  it('非 Anthropic 或普通 400 不归签名拒绝', () => {
    expect(
      classifyProviderFailure({
        api: 'openai-responses',
        status: 400,
        message: '400 compaction_content_mismatch',
      }).kind,
    ).not.toBe('signed_content_rejection');
    expect(
      classifyProviderFailure({
        api: 'anthropic-messages',
        status: 400,
        message: '400 invalid request payload',
      }).kind,
    ).toBe('unknown');
  });
});
