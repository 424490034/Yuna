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
