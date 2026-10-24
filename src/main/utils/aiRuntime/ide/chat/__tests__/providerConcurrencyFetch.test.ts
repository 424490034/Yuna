/**
 * provider 并发闸门单测（环境变量解析 + fetch 包装 + 流式释放）
 *
 * @jest-environment node
 */
import {
  PROVIDER_CONCURRENCY_ENV,
  readProviderConcurrencyLimit,
  setConfiguredProviderConcurrencyLimit,
  withProviderConcurrencyFetch,
  type ProviderFetchLike,
} from '../providerConcurrencyCore';

/** 保存并恢复环境变量 */
function withEnv(env: Record<string, string>, run: () => void | Promise<void>): Promise<void> {
  const saved = new Map<string, string | undefined>();
  for (const key of Object.keys(env)) {
    saved.set(key, process.env[key]);
    process.env[key] = env[key];
  }
  return Promise.resolve(run()).finally(() => {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

describe('readProviderConcurrencyLimit', () => {
  const scopedKey = `${PROVIDER_CONCURRENCY_ENV}_SOME_VENDOR`;

  afterEach(() => {
    delete process.env[PROVIDER_CONCURRENCY_ENV];
    delete process.env[scopedKey];
  });

  it('未配置时使用默认上限', () => {
    expect(readProviderConcurrencyLimit('some-vendor')).toBe(4);
  });

  it('全局上限生效', async () => {
    await withEnv({ [PROVIDER_CONCURRENCY_ENV]: '3' }, () => {
      expect(readProviderConcurrencyLimit('some-vendor')).toBe(3);
    });
  });

  it('厂商级覆盖全局', async () => {
    await withEnv({ [PROVIDER_CONCURRENCY_ENV]: '2', [scopedKey]: '5' }, () => {
      expect(readProviderConcurrencyLimit('some.vendor')).toBe(5);
      expect(readProviderConcurrencyLimit('other')).toBe(2);
    });
  });

  it('非法值视为不限', async () => {
    await withEnv({ [PROVIDER_CONCURRENCY_ENV]: 'abc' }, () => {
      expect(readProviderConcurrencyLimit('some-vendor')).toBeUndefined();
    });
    await withEnv({ [PROVIDER_CONCURRENCY_ENV]: '0' }, () => {
      expect(readProviderConcurrencyLimit('some-vendor')).toBeUndefined();
    });
  });

  it('设置域上限在环境变量缺省时生效', () => {
    setConfiguredProviderConcurrencyLimit(3);
    try {
      expect(readProviderConcurrencyLimit('some-vendor')).toBe(3);
    } finally {
      setConfiguredProviderConcurrencyLimit(0);
    }
  });

  it('环境变量优先于设置域上限', async () => {
    setConfiguredProviderConcurrencyLimit(3);
    try {
      await withEnv({ [PROVIDER_CONCURRENCY_ENV]: '5' }, () => {
        expect(readProviderConcurrencyLimit('some-vendor')).toBe(5);
      });
    } finally {
      setConfiguredProviderConcurrencyLimit(0);
    }
  });
});

describe('withProviderConcurrencyFetch', () => {
  it('显式关闭限流时原样返回', async () => {
    await withEnv({ [PROVIDER_CONCURRENCY_ENV]: '0' }, () => {
      const base: ProviderFetchLike = async () => new Response('ok');
      expect(withProviderConcurrencyFetch('no-limit-provider', base)).toBe(base);
    });
  });

  it('并发不超过上限', async () => {
    let active = 0;
    let peak = 0;
    const base: ProviderFetchLike = async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active -= 1;
      return new Response('ok');
    };
    const limited = withProviderConcurrencyFetch('limit-provider-a', base, 2);
    const results = await Promise.all(
      [0, 1, 2, 3].map(async () => (await limited('http://example.com')).text()),
    );
    expect(results).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(peak).toBe(2);
  });

  it('流式响应在 body 结束前持续占用名额', async () => {
    let started = 0;
    const base: ProviderFetchLike = async () => {
      started += 1;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('chunk'));
            // info 保持流打开，模拟流式响应未结束
          },
        }),
      );
    };
    const limited = withProviderConcurrencyFetch('stream-provider', base, 1);
    const first = await limited('http://example.com');
    const secondPromise = limited('http://example.com');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(started).toBe(1);

    // info 取消首个响应体后才释放名额，第二个请求得以发起
    await first.body?.cancel();
    const second = await secondPromise;
    expect(started).toBe(2);
    await second.body?.cancel();
  });

  it('请求失败时立即释放名额', async () => {
    let calls = 0;
    const base: ProviderFetchLike = async () => {
      calls += 1;
      throw new Error('boom');
    };
    const limited = withProviderConcurrencyFetch('fail-provider', base, 1);
    await expect(limited('http://example.com')).rejects.toThrow('boom');
    await expect(limited('http://example.com')).rejects.toThrow('boom');
    expect(calls).toBe(2);
  });
});
