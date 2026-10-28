/**
 * @jest-environment node
 */
// info streamErrorHandler 单元测试
// info 覆盖：上游原始错误详情（detail）与状态码透出，供错误事件与界面和日志同源展示

import { classifyStreamError, describeStreamError } from '../streamErrorHandler';
import { AiRuntimeError } from '../types';

/** 构造带状态码的错误对象（模拟 SDK 抛出的 HTTP 错误） */
function errWithStatus(status: number, message: string): Error {
  const e = new Error(message);
  (e as Error & { status?: number }).status = status;
  return e;
}

describe('describeStreamError 上游详情透出', () => {
  it('带 4xx 状态的普通错误 → 分类文案 + 保留上游原文 detail + 状态码', () => {
    const raw =
      'HTTP 400: {"error":{"message":"Request is missing x-opencode-session and cannot be routed efficiently."}}';
    const desc = describeStreamError(errWithStatus(400, raw));
    expect(desc.statusCode).toBe(400);
    // info detail 必须含上游原文，界面展开时才能看到真实原因（而非只剩通用中文提示）
    expect(desc.detail).toContain('missing x-opencode-session');
  });

  it('5xx 服务端错误 → 可重试标记与上游详情同时保留', () => {
    const desc = describeStreamError(errWithStatus(503, 'upstream 503 body: no available channel'));
    expect(desc.statusCode).toBe(503);
    expect(desc.retryable).toBe(true);
    expect(desc.detail).toContain('no available channel');
  });

  it('已是 AiRuntimeError 时原样透传 detail 与状态码（不重复分类）', () => {
    const err = new AiRuntimeError(
      'AIRUNTIME_SERVER_ERROR',
      'AI 服务暂时不可用，请稍后重试',
      'upstream 503 body',
      true,
      503,
    );
    const desc = describeStreamError(err);
    expect(desc.code).toBe('AIRUNTIME_SERVER_ERROR');
    expect(desc.statusCode).toBe(503);
    expect(desc.detail).toBe('upstream 503 body');
  });

  it('非 Error 的结构化伪错误对象 → 仍能取到 message 作为 detail', () => {
    const desc = describeStreamError({ message: 'stream aborted by provider', statusCode: 400 });
    expect(desc.statusCode).toBe(400);
    expect(desc.detail).toContain('stream aborted by provider');
  });
});

describe('describeStreamError 上游错误壳解析', () => {
  it('Anthropic 壳（无状态码）→ 用户消息携带上游 type 与 message 原文', () => {
    const raw =
      '{"type":"error","error":{"type":"ModelProtocolUnsupported","message":"Model does not support this protocol."}}';
    const desc = describeStreamError(raw);
    expect(desc.message).toContain('ModelProtocolUnsupported');
    expect(desc.message).toContain('Model does not support this protocol.');
    // info detail 保留原始 JSON 全文，界面展开可回溯
    expect(desc.detail).toContain('ModelProtocolUnsupported');
  });

  it('403 + RegionError 壳 → 认证分类保持，消息透出地区原因', () => {
    const raw =
      'HTTP 403: {"type":"error","error":{"type":"RegionError","message":"This model is not available in your country"}}';
    const desc = describeStreamError(errWithStatus(403, raw));
    expect(desc.code).toBe('AIRUNTIME_UNAUTHORIZED');
    expect(desc.statusCode).toBe(403);
    expect(desc.message).toContain('RegionError');
    expect(desc.message).toContain('This model is not available in your country');
  });

  it('OpenAI 壳（400）→ 消息携带上游 server_error 明细', () => {
    const raw =
      '{"error":{"type":"server_error","message":"Upstream request failed: Invalid credential"}}';
    const desc = describeStreamError(errWithStatus(400, raw));
    expect(desc.statusCode).toBe(400);
    expect(desc.message).toContain('server_error');
    expect(desc.message).toContain('Upstream request failed: Invalid credential');
  });

  it('429 限流 + 错误壳 → 分类码不变，壳信息进 detail', () => {
    const raw =
      '{"error":{"type":"rate_limit_error","message":"Too many requests"}}';
    const desc = describeStreamError(errWithStatus(429, raw));
    expect(desc.code).toBe('AIRUNTIME_RATE_LIMITED');
    expect(desc.retryable).toBe(true);
    expect(desc.detail).toContain('rate_limit_error');
  });

  it('非 JSON 普通错误 → 行为不变（回归）', () => {
    const desc = describeStreamError(errWithStatus(400, 'plain bad request text'));
    expect(desc.message).toContain('HTTP 400');
    expect(desc.detail).toBe('plain bad request text');
  });
});

describe('describeStreamError 网络错误文案区分（A2.5）', () => {
  it('DNS 解析失败（ENOTFOUND）→ 域名解析专属文案，不再是通用超时文案', () => {
    const cause = new TypeError('getaddrinfo ENOTFOUND api.example.com');
    (cause as Error & { code?: string }).code = 'ENOTFOUND';
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    const desc = describeStreamError(wrapped);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('域名解析失败');
    expect(desc.message).not.toContain('AI 调用超时');
  });

  it('连接拒绝（ECONNREFUSED）→ 拒绝连接专属文案', () => {
    const err = new Error('connect ECONNREFUSED 127.0.0.1:443');
    (err as Error & { code?: string }).code = 'ECONNREFUSED';
    const desc = describeStreamError(err);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('拒绝连接');
  });

  it('网络不可达（ENETUNREACH）→ 离线专属文案', () => {
    const desc = describeStreamError(new Error('connect ENETUNREACH 1.2.3.4:443'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toContain('网络不可达');
  });

  it('超时（timeout 文案）→ 保持既有通用超时文案', () => {
    const desc = describeStreamError(new Error('Request timed out'));
    expect(desc.message).toBe('AI 调用超时，请检查网络后重试');
  });

  it('不可判定网络错误（裸 fetch failed）→ 回落既有通用文案', () => {
    const desc = describeStreamError(new TypeError('fetch failed'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.message).toBe('AI 调用超时，请检查网络后重试');
  });

  it('分类码与重试判定不回归：网络错误仍 AIRUNTIME_NETWORK_ERROR 且可重试', () => {
    const desc = describeStreamError(new Error('getaddrinfo EAI_AGAIN api.example.com'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
  });

  it('cause 链保留：classifyStreamError 抛出的分类错误挂底层原始错误', () => {
    const cause = new TypeError('getaddrinfo ENOTFOUND api.example.com');
    (cause as Error & { code?: string }).code = 'ENOTFOUND';
    const wrapped = new TypeError('fetch failed');
    (wrapped as { cause?: unknown }).cause = cause;
    expect(() => classifyStreamError(wrapped, 100)).toThrow(AiRuntimeError);
    let thrown: unknown;
    try {
      classifyStreamError(wrapped, 100);
    } catch (e) {
      thrown = e;
    }
    const classified = thrown as AiRuntimeError;
    expect(classified.cause).toBe(wrapped);
    expect((classified.cause as { cause?: unknown }).cause).toBe(cause);
    expect(classified.message).toContain('域名解析失败');
  });

  it('detail 行为兼容：网络错误 detail 含原始错误全文', () => {
    const raw = 'connect ECONNREFUSED 127.0.0.1:443';
    const desc = describeStreamError(new Error(raw));
    expect(desc.detail).toBe(raw);
  });
});

describe('describeStreamError 空流产出瞬态分类', () => {
  it('SDK 空流兜底（No output generated）→ 瞬态可重试', () => {
    // info 流无正文即结束时 SDK 以空产出错误兜底；无可见产出重放安全，须判可重试
    const desc = describeStreamError(
      new Error('No output generated. Check the stream for errors.'),
    );
    expect(desc.retryable).toBe(true);
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
  });

  it('空产出文案变体（no output generated / empty response）→ 同口径可重试', () => {
    expect(describeStreamError(new Error('no output generated')).retryable).toBe(true);
    expect(describeStreamError(new Error('empty response from upstream')).retryable).toBe(true);
    expect(describeStreamError(new Error('no response data received')).retryable).toBe(true);
  });

  it('无状态码无关键词的未知错误 → 保持通用兜底不可重试（回归）', () => {
    const desc = describeStreamError(new Error('some provider weirdness'));
    expect(desc.retryable).toBe(false);
    expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
  });
});

describe('describeStreamError Chromium 网络栈瞬态分类（net::ERR_*）', () => {
  it('net::ERR_CONNECTION_REFUSED → 网络错误可重试 + 拒绝连接专属文案', () => {
    // info Electron net 栈以 net::ERR_* 冒泡，不携带 ECONNREFUSED 等 errno 形态
    const desc = describeStreamError(new Error('net::ERR_CONNECTION_REFUSED'));
    expect(desc.code).toBe('AIRUNTIME_NETWORK_ERROR');
    expect(desc.retryable).toBe(true);
    expect(desc.message).toContain('拒绝连接');
  });

  it('瞬态连接类（RESET/CLOSED/TIMED_OUT）→ 同口径可重试', () => {
    expect(describeStreamError(new Error('net::ERR_CONNECTION_RESET')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_CONNECTION_CLOSED')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_TIMED_OUT')).retryable).toBe(true);
    expect(describeStreamError(new Error('net::ERR_EMPTY_RESPONSE')).retryable).toBe(true);
  });

  it('非瞬态 Chromium 错误（无效 URL）→ 保持通用兜底不可重试', () => {
    const desc = describeStreamError(new Error('net::ERR_INVALID_URL'));
    expect(desc.retryable).toBe(false);
    expect(desc.code).toBe('AIRUNTIME_TOOL_CALL_FAILED');
  });
});
