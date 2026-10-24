/**
 * @jest-environment node
 */
// info streamErrorHandler 单元测试
// info 覆盖：上游原始错误详情（detail）与状态码透出，供错误事件与界面和日志同源展示

import { describeStreamError } from '../streamErrorHandler';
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
