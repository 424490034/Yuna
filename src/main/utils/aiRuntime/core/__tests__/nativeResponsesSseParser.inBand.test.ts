/**
 * @jest-environment node
 */
// info Responses 流内失败报文归一测试
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { createStreamState, handleResponsesEvent } from '../nativeResponsesSseParser';

/** 执行事件并收集 part */
const drain = (
  event: Parameters<typeof handleResponsesEvent>[0],
): LanguageModelV3StreamPart[] => [...handleResponsesEvent(event, createStreamState())];

describe('Responses 流内失败报文归一', () => {
  it('顶层 error 帧保留 code 与状态码', () => {
    const parts = drain({
      type: 'error',
      error: { message: 'rate limited', code: '429' },
    });
    const error = (parts.find((part) => part.type === 'error') as { error: Error }).error;
    expect(error.message).toBe('rate limited');
    expect((error as unknown as Record<string, unknown>).statusCode).toBe(429);
    expect((error as unknown as Record<string, unknown>).errorCode).toBe('429');
  });

  it('response.failed 携带 status_details 明细', () => {
    const parts = drain({
      type: 'response.failed',
      response: {
        status: 'failed',
        error: { message: 'server exploded', code: 'server_error' },
      },
      status_details: { error: { code: 'server_error', message: 'server exploded' } },
    });
    const error = (parts.find((part) => part.type === 'error') as { error: Error }).error;
    expect(error.message).toBe('server exploded');
    expect((error as unknown as Record<string, unknown>).errorCode).toBe('server_error');
  });

  it('正常完成事件不产出 error part（回归）', () => {
    const parts = drain({
      type: 'response.completed',
      response: { status: 'completed' },
    });
    expect(parts.some((part) => part.type === 'error')).toBe(false);
  });
});
