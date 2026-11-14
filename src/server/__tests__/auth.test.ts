/**
 * @jest-environment node
 */
import type { Request } from 'express';
import { readRequestToken, tokensMatch } from '../middleware/auth';

/**
 * 构造带请求头的假请求
 * @param headers 请求头集合
 * @returns Express 请求
 */
const createRequest = (
  headers: Record<string, string>,
): Request => {
  return {
    header: (name: string) => headers[name.toLowerCase()],
  } as unknown as Request;
};

describe('auth helpers', () => {
  it('常量时间比较令牌', () => {
    expect(tokensMatch('token-123', 'token-123')).toBe(true);
    expect(tokensMatch('token-123', 'token-124')).toBe(false);
    expect(tokensMatch('token-123', 'token-12')).toBe(false);
    expect(tokensMatch('', '')).toBe(false);
  });

  it('支持 x-yuna-token 与 Bearer 两种令牌', () => {
    expect(
      readRequestToken(createRequest({ 'x-yuna-token': 'abc' })),
    ).toBe('abc');
    expect(
      readRequestToken(createRequest({ authorization: 'Bearer def' })),
    ).toBe('def');
    expect(readRequestToken(createRequest({}))).toBe('');
  });
});
