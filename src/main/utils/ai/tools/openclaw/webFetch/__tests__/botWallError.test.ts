/**
 * 反爬墙错误的构造测试，验证退避时间会透出给调用方
 */
import { createBotWallError } from '../botWallError';
import { blockedResult } from '../botWallShared';

describe('createBotWallError', () => {
  it('把 retryAfterMs 挂到错误并写入消息', () => {
    const result = blockedResult({
      kind: 'rate_limit',
      reason: 'http:429',
      retryAfterMs: 7000,
    });
    const error = createBotWallError(result, 429);
    expect(error.retryAfterMs).toBe(7000);
    expect(error.wallKind).toBe('rate_limit');
    expect(error.message).toContain('429');
    expect(error.message).toContain('Retry after 7000ms');
  });

  it('没有退避时间时不附加提示', () => {
    const result = blockedResult({ kind: 'forbidden', reason: 'http:403' });
    const error = createBotWallError(result, 403);
    expect(error.retryAfterMs).toBeUndefined();
    expect(error.message).not.toContain('Retry after');
  });
});
