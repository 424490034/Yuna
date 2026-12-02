/**
 * 导出匿名器 fallback 处理测试 — {from,trigger,reason} 保结构、未知来源不丢上下文且不泄密
 */

import {
  anonymizeExport,
  anonymizeFallbackCause,
  FALLBACK_UNKNOWN_SOURCE,
} from '../exportAnonymizeCore';

/** 测试用密钥形态 */
const SECRET = `sk-${'k'.repeat(40)}`;

describe('anonymizeFallbackCause', () => {
  it('保留 from 与 trigger，仅脱敏 reason', () => {
    const result = anonymizeFallbackCause({
      from: 'model-a',
      trigger: 'agent-loop',
      reason: `provider failed with ${SECRET}`,
    });
    expect(result.cause.from).toBe('model-a');
    expect(result.cause.trigger).toBe('agent-loop');
    expect(String(result.cause.reason)).not.toContain(SECRET);
    expect(result.redacted).toBe(true);
  });

  it('未知来源给占位且不丢其余上下文，值仍脱敏', () => {
    const result = anonymizeFallbackCause({
      trigger: 'weird-trigger',
      reason: 'boom',
      extra: { note: 'contact dev@example.com' },
    });
    expect(result.cause.from).toBe(FALLBACK_UNKNOWN_SOURCE);
    expect(result.cause.trigger).toBe('unknown');
    expect(result.cause.extra).toEqual({ note: 'contact [REDACTED_EMAIL]' });
    expect(result.redacted).toBe(true);
  });

  it('非对象来源转为可读占位而非丢弃', () => {
    const result = anonymizeFallbackCause('plain-cause');
    expect(result.cause.from).toBe('plain-cause');
    expect(result.cause.trigger).toBe('unknown');
    expect(anonymizeFallbackCause(null).cause.from).toBe(FALLBACK_UNKNOWN_SOURCE);
  });
});

describe('anonymizeExport fallback 扫描', () => {
  it('对文本中 fallback 结构脱敏并计数', () => {
    const text = [
      '{',
      '  "kind": "model_change",',
      '  "from": "model-a",',
      `  "fallback": {"from": "model-a", "trigger": "request-error", "reason": "${SECRET}"}`,
      '}',
    ].join('\n');
    const result = anonymizeExport(text);
    expect(result.counts.fallbacks).toBe(1);
    expect(result.text).not.toContain(SECRET);
    expect(result.text).toContain('"trigger":"request-error"');
    expect(result.text).toContain('"from":"model-a"');
  });

  it('无 fallback 时文本保持原样', () => {
    const text = '普通文本，无敏感信息';
    const result = anonymizeExport(text);
    expect(result.text).toBe(text);
    expect(result.counts.fallbacks).toBe(0);
  });
});
