// info RateLimitMiddleware 单测：限额放行/拒绝、Retry-After 估算、未限速放行
import { rateLimitMiddleware } from '../RateLimitMiddleware';

describe('rateLimitMiddleware', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    rateLimitMiddleware.reset('key-a');
    rateLimitMiddleware.reset('key-b');
  });

  // info 限额内连续放行，超出后拒绝并给出等待秒数
  it('超出每分钟限额时拒绝并返回重试秒数', () => {
    const first = rateLimitMiddleware.check('key-a', 2);
    const second = rateLimitMiddleware.check('key-a', 2);
    const third = rateLimitMiddleware.check('key-a', 2);

    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(true);
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  // info 未配置限额（<=0 或缺省）时不限速
  it('未配置限额时始终放行', () => {
    expect(rateLimitMiddleware.check('key-b').allowed).toBe(true);
    expect(rateLimitMiddleware.check('key-b', 0).allowed).toBe(true);
  });

  // info 时间推进后令牌补充，允许后续请求
  it('令牌按时间补充后恢复放行', () => {
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(10_000);
    expect(rateLimitMiddleware.check('key-a', 60).allowed).toBe(true);

    // info 耗尽 60 个令牌
    for (let i = 0; i < 59; i += 1) {
      expect(rateLimitMiddleware.check('key-a', 60).allowed).toBe(true);
    }
    expect(rateLimitMiddleware.check('key-a', 60).allowed).toBe(false);

    // info 推进 1 秒补充 1 个令牌
    nowSpy.mockReturnValue(11_000);
    expect(rateLimitMiddleware.check('key-a', 60).allowed).toBe(true);
  });

  // info reset 清除限额档位
  it('reset 后重新获得完整令牌', () => {
    rateLimitMiddleware.check('key-a', 1);
    expect(rateLimitMiddleware.check('key-a', 1).allowed).toBe(false);

    rateLimitMiddleware.reset('key-a');
    expect(rateLimitMiddleware.check('key-a', 1).allowed).toBe(true);
  });
});
