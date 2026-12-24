/**
 * 对话错误类别推导与展示结论测试：
 * - 复用既有错误码 / 状态码词汇，不新造类别；
 * - 签名内容拒绝优先于额度类文本；
 * - 未知错误保持 unknown，不冒充已知类别；
 * - 额度 / 限流仅在存在时间字段时给出重置提示。
 */

import type { ChatErrorKind, ChatMessageErrorInfo } from '../../../../../../agent-chat/src/types/threadTypes';
import { resolveChatErrorKind } from '../../../../../../agent-chat/src/i18n/chatErrorKind';
import { defaultT } from '../../../../../../agent-chat/src/i18n/createTranslate';
import { describeChatError } from '../../../../../../agent-chat/src/i18n/translateChatError';

/** 类别推导表[说明, 错误信息, 期望类别] */
const KIND_CASES: ReadonlyArray<readonly [string, ChatMessageErrorInfo, ChatErrorKind]> = [
  ['402 计费墙', { statusCode: 402 }, 'quota_billing'],
  [
    '429 不可重试视为用量窗口',
    { code: 'AIRUNTIME_RATE_LIMITED', statusCode: 429, retryable: false },
    'quota_window',
  ],
  [
    '429 可重试视为瞬时频控',
    { code: 'AIRUNTIME_RATE_LIMITED', statusCode: 429, retryable: true },
    'rate_limit',
  ],
  [
    '并发文案细分为并发上限',
    {
      code: 'AIRUNTIME_RATE_LIMITED',
      statusCode: 429,
      retryable: true,
      detail: 'Too many concurrent requests',
    },
    'concurrency_limit',
  ],
  ['503 视为容量不足', { statusCode: 503 }, 'capacity_exhausted'],
  ['500 视为服务端错误', { statusCode: 500 }, 'server_error'],
  ['401 视为认证失败', { statusCode: 401 }, 'auth_failed'],
  ['403 视为认证失败', { statusCode: 403 }, 'auth_failed'],
  [
    '账户策略优先于普通 403',
    { code: 'AIRUNTIME_ACCOUNT_POLICY', statusCode: 403 },
    'policy_denied',
  ],
  [
    '签名内容拒绝优先于额度文本',
    {
      code: 'AIRUNTIME_SIGNED_CONTENT_REJECTED',
      statusCode: 400,
      detail: 'quota exceeded, compaction_content_mismatch',
    },
    'signed_content_rejected',
  ],
  [
    '400 上下文溢出证据',
    { code: 'AIRUNTIME_BAD_REQUEST', statusCode: 400, detail: 'prompt is too long' },
    'context_overflow',
  ],
  [
    '413 载荷过大',
    { code: 'AIRUNTIME_BAD_REQUEST', statusCode: 413 },
    'payload_rejected',
  ],
  [
    '400 无证据保持未知',
    { code: 'AIRUNTIME_BAD_REQUEST', statusCode: 400 },
    'unknown',
  ],
  [
    '内容安全拦截',
    { code: 'AIRUNTIME_CONTENT_BLOCKED', statusCode: 400 },
    'content_blocked',
  ],
  [
    '网络中断',
    { code: 'AIRUNTIME_NETWORK_ERROR' },
    'transport_transient',
  ],
  ['无结构化信号保持未知', {}, 'unknown'],
  ['未知状态码保持未知', { statusCode: 418 }, 'unknown'],
];

describe('resolveChatErrorKind', () => {
  for (const [label, error, expected] of KIND_CASES) {
    it(label, () => {
      expect(resolveChatErrorKind({ error })).toBe(expected);
    });
  }

  it('事件携带规范类别时直接采用', () => {
    expect(
      resolveChatErrorKind({ error: { kind: 'retries_exhausted', statusCode: 500 } }),
    ).toBe('retries_exhausted');
  });
});

describe('describeChatError', () => {
  it('额度窗口在存在相对等待字段时展示重置提示', () => {
    const presentation = describeChatError(
      {
        error: {
          code: 'AIRUNTIME_RATE_LIMITED',
          statusCode: 429,
          retryable: false,
          retryAfterMs: 90_000,
        },
      },
      defaultT,
    );
    expect(presentation.kind).toBe('quota_window');
    expect(presentation.tone).toBe('warning');
    expect(presentation.title).toBe('用量已达上限');
    expect(presentation.resetHint).toBe('建议 2 分钟后重试。');
  });

  it('额度窗口在存在绝对重置时间时展示重置提示', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    const presentation = describeChatError(
      {
        now,
        error: { statusCode: 402, retryable: false, resetsAtMs: now + 3 * 60 * 60 * 1000 },
      },
      defaultT,
    );
    expect(presentation.kind).toBe('quota_billing');
    expect(presentation.resetHint).toBe('预计 3 小时后重置。');
  });

  it('时间字段缺失或已过期时不展示重置提示', () => {
    const now = Date.UTC(2026, 0, 1, 0, 0, 0);
    expect(
      describeChatError(
        { now, error: { statusCode: 429, retryable: false, retryAfterMs: 0 } },
        defaultT,
      ).resetHint,
    ).toBe('');
    expect(
      describeChatError(
        { now, error: { statusCode: 429, retryable: false, resetsAtMs: now - 1 } },
        defaultT,
      ).resetHint,
    ).toBe('');
  });

  it('认证失败为危险色调且不建议重置', () => {
    const presentation = describeChatError(
      { error: { code: 'AIRUNTIME_UNAUTHORIZED', statusCode: 401, retryable: false } },
      defaultT,
    );
    expect(presentation.kind).toBe('auth_failed');
    expect(presentation.tone).toBe('danger');
    expect(presentation.retryable).toBe(false);
    expect(presentation.resetHint).toBe('');
  });

  it('未知错误给出通用兜底标题', () => {
    const presentation = describeChatError({ error: { statusCode: 418 } }, defaultT);
    expect(presentation.kind).toBe('unknown');
    expect(presentation.title).toBe('请求失败');
  });

  it('无结构化错误信息时不展示标题与建议', () => {
    const presentation = describeChatError({}, defaultT);
    expect(presentation.title).toBe('');
    expect(presentation.hint).toBe('');
    expect(presentation.resetHint).toBe('');
  });

  it('不足一分钟的重置提示走「即将」短语', () => {
    const presentation = describeChatError(
      { error: { statusCode: 429, retryable: false, retryAfterMs: 30_000 } },
      defaultT,
    );
    expect(presentation.resetHint).toBe('建议 不到 1 分钟后重试。');
  });
});
