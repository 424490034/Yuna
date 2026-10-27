/**
 * @jest-environment node
 */
// info oneshotRetryCore 一次性重试测试：错误分类、单次重试与不可重试直抛
import {
  decideOneshotRetry,
  isRetryableOneshotError,
  runOneshotRetry,
} from '../oneshotRetryCore';

describe('isRetryableOneshotError', () => {
  it('429 与 5xx 可重试', () => {
    expect(isRetryableOneshotError({ status: 429 })).toBe(true);
    expect(isRetryableOneshotError({ statusCode: 500 })).toBe(true);
    expect(isRetryableOneshotError({ status: 529 })).toBe(true);
  });

  it('4xx（除 429）不可重试', () => {
    expect(isRetryableOneshotError({ status: 400 })).toBe(false);
    expect(isRetryableOneshotError({ status: 401 })).toBe(false);
  });

  it('中止与超时错误不可重试', () => {
    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    const timeoutError = new Error('timeout');
    timeoutError.name = 'TimeoutError';
    expect(isRetryableOneshotError(abortError)).toBe(false);
    expect(isRetryableOneshotError(timeoutError)).toBe(false);
  });

  it('无状态码时按瞬态文案识别', () => {
    expect(isRetryableOneshotError(new Error('fetch failed'))).toBe(true);
    expect(isRetryableOneshotError(new Error('provider overloaded'))).toBe(true);
    expect(isRetryableOneshotError(new Error('invalid api key'))).toBe(false);
  });

  it('网关 200 非 JSON 应答（解析类）可重试', () => {
    expect(isRetryableOneshotError(new Error('Invalid JSON response'))).toBe(true);
    expect(isRetryableOneshotError(new Error('Unexpected end of JSON input'))).toBe(true);
    expect(isRetryableOneshotError(new Error('Unexpected token < in JSON'))).toBe(true);
  });
});

describe('runOneshotRetry', () => {
  it('可重试错误重试一次并返回第二次结果', async () => {
    const runs: number[] = [];
    const result = await runOneshotRetry({
      run: async (attempt) => {
        runs.push(attempt);
        if (attempt === 1) {
          throw { status: 503 };
        }
        return 'ok';
      },
      isRetryable: isRetryableOneshotError,
    });

    expect(result).toEqual({ value: 'ok', attempts: 2, retried: true });
    expect(runs).toEqual([1, 2]);
  });

  it('不可重试错误直接抛出且只执行一次', async () => {
    const runs: number[] = [];
    await expect(
      runOneshotRetry({
        run: async (attempt) => {
          runs.push(attempt);
          throw new Error('invalid api key');
        },
        isRetryable: isRetryableOneshotError,
      }),
    ).rejects.toThrow('invalid api key');
    expect(runs).toEqual([1]);
  });

  it('首次成功不重试', async () => {
    const result = await runOneshotRetry({
      run: async () => 'ok',
      isRetryable: isRetryableOneshotError,
    });
    expect(result).toEqual({ value: 'ok', attempts: 1, retried: false });
  });
});

describe('decideOneshotRetry', () => {
  it('已重试过则不再重试', () => {
    expect(decideOneshotRetry({ status: 500 }, 2, isRetryableOneshotError)).toEqual({
      retry: false,
      reason: 'already-retried',
    });
  });
});
