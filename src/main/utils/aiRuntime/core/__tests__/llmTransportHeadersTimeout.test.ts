/**
 * @jest-environment node
 */
// info 请求级首包超时测试：超时触发可重试分类、用户中止不误报、响应头返回后解除、
// info FIRST_CHUNK_MS=0 仅关闭流首包看门狗（请求级预算独立兜底不裸奔）
import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  fetchWithHeadersTimeout,
  isRetryableTransportError,
  resolveConnectionTimeoutMs,
  resolveHeadersTimeoutMs,
  resolveLocalLlmHeadersTimeoutMs,
} from '../llmTransportCore';

// info 宽松 fetch 形态替身
type FetchStub = (
  url: string | URL | globalThis.Request,
  init?: RequestInit,
) => Promise<Response>;

// info 保存/恢复环境变量的工具函数（避免用例间串扰）
function withEnv(env: Record<string, string | undefined>, fn: () => void): void {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

// info 可中止 sleep
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

// info 异步用例版环境保存/恢复（await 完成后再恢复，防恢复早于断言执行）
async function withEnvAsync(
  env: Record<string, string | undefined>,
  fn: () => Promise<void>,
): Promise<void> {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    await fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

// info 组合 signal 中止即以中止原因拒绝的挂起 fetch 替身（供超时/中止行为验证）
const abortAwareHangingFetch: FetchStub = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (!signal) {
      return;
    }
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

describe('resolveConnectionTimeoutMs', () => {
  it('缺省为 60s（可在 60-70s 网关静默内触发重试），env 显式覆盖/0 关闭', () => {
    withEnv({ YUNA_LLM_CONNECT_TIMEOUT_MS: undefined }, () => {
      expect(DEFAULT_CONNECTION_TIMEOUT_MS).toBe(60_000);
      expect(resolveConnectionTimeoutMs()).toBe(60_000);
    });
    withEnv({ YUNA_LLM_CONNECT_TIMEOUT_MS: '30000' }, () => {
      expect(resolveConnectionTimeoutMs()).toBe(30_000);
    });
    withEnv({ YUNA_LLM_CONNECT_TIMEOUT_MS: '0' }, () => {
      expect(resolveConnectionTimeoutMs()).toBe(0);
    });
    withEnv({ YUNA_LLM_CONNECT_TIMEOUT_MS: 'bad' }, () => {
      expect(resolveConnectionTimeoutMs()).toBe(60_000);
    });
  });
});

describe('resolveHeadersTimeoutMs', () => {
  it('缺省被连接层上限收窄到 60s（不再等待首事件预算）', () => {
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
      },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: '120000',
        YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
      },
      () => {
        // info 空闲预算 120s < 300s 下限 → 首事件预算 300s，仍被 60s 连接层上限收窄
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
  });

  it('连接层上限可被 env 收窄/关闭（0 回落到首事件预算）', () => {
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: '30000',
      },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(30_000);
      },
    );
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: '0',
      },
      () => {
        // info 关闭连接层上限时回落到首事件预算 max(300s, idle 900s)=900s
        expect(resolveHeadersTimeoutMs()).toBe(900_000);
      },
    );
  });

  it('YUNA_API_TIMEOUT_MS 部署级覆盖优先；首包 env 正值同源收窄；0 仅关闭流首包看门狗', () => {
    withEnv(
      { YUNA_API_TIMEOUT_MS: '30000', YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '60000' },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(30_000);
      },
    );
    withEnv(
      { YUNA_API_TIMEOUT_MS: undefined, YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '60000' },
      () => {
        // info 显式首包预算被尊重，不再受 300s 连接层上限收窄
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0',
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
      },
      () => {
        // info 0 关闭的是流首包看门狗：请求级首包超时独立推导，仍由连接层 60s 上限兜底
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
  });

  it('FIRST_CHUNK_MS=0 时请求级预算仍由连接层上限兜底', () => {
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0',
        YUNA_AGENT_STREAM_IDLE_MS: '120000',
        YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
      },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
  });
});

describe('fetchWithHeadersTimeout', () => {
  it('响应头超时触发：错误含 timeout 关键词且可重试分类', async () => {
    await withEnvAsync({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '50' }, async () => {
      let caught: unknown;
      try {
        await fetchWithHeadersTimeout(abortAwareHangingFetch, 'https://example.invalid', {});
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toContain('headers timeout');
      expect(isRetryableTransportError(caught)).toBe(true);
    });
  });

  it('用户中止不误报超时：保持原始 AbortError 语义', async () => {
    await withEnvAsync({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '5000' }, async () => {
      const controller = new AbortController();
      const running = fetchWithHeadersTimeout(abortAwareHangingFetch, 'https://example.invalid', {
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(), 10);
      let caught: unknown;
      try {
        await running;
      } catch (err) {
        caught = err;
      }
      expect((caught as Error).name).toBe('AbortError');
      expect((caught as Error).message).not.toContain('timeout');
      expect(isRetryableTransportError(caught)).toBe(false);
    });
  });

  it('响应头返回后超时解除：长流正文读取不受预算限制', async () => {
    await withEnvAsync({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '100' }, async () => {
      // info 30ms 返回响应头（预算内），随后静默超过预算窗口：不误杀
      const quickHeadersFetch: FetchStub = (async () => {
        await delay(30);
        return new Response('{"ok":true}');
      }) as FetchStub;
      const response = await fetchWithHeadersTimeout(quickHeadersFetch, 'https://example.invalid', {});
      expect(await response.text()).toBe('{"ok":true}');
      await delay(150);
    });
  });

  it('FIRST_CHUNK_MS=0 不再裸奔：连接层 60s 上限兜底中止挂死请求', async () => {
    jest.useFakeTimers();
    try {
      await withEnvAsync(
        {
          YUNA_API_TIMEOUT_MS: undefined,
          YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0',
          YUNA_AGENT_STREAM_IDLE_MS: undefined,
          YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
        },
        async () => {
          // info 缺省连接层上限 60s：定时器照常装载，挂死请求到点被中止
          const running = fetchWithHeadersTimeout(abortAwareHangingFetch, 'https://example.invalid', {});
          const pending = expect(running).rejects.toThrow('headers timeout');
          await jest.advanceTimersByTimeAsync(60_000);
          await pending;
        },
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('连接层上限可配置：YUNA_LLM_CONNECT_TIMEOUT_MS 缩短响应头等待', async () => {
    await withEnvAsync(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: '50',
      },
      async () => {
        let caught: unknown;
        try {
          await fetchWithHeadersTimeout(abortAwareHangingFetch, 'https://example.invalid', {});
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(Error);
        expect((caught as Error).message).toContain('headers timeout');
        expect((caught as Error).message).toContain('50');
        expect(isRetryableTransportError(caught)).toBe(true);
      },
    );
  });

  it('响应头等待超过慢响应阈值时发出告警但不中止请求', async () => {
    jest.useFakeTimers();
    try {
      await withEnvAsync(
        {
          YUNA_API_TIMEOUT_MS: undefined,
          YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
          YUNA_LLM_CONNECT_TIMEOUT_MS: '600000',
        },
        async () => {
          let resolveFetch: (response: Response) => void = () => undefined;
          const slowFetch: FetchStub = () =>
            new Promise<Response>((resolve) => {
              resolveFetch = resolve;
            });
          const onSlowHeaders = jest.fn();
          const running = fetchWithHeadersTimeout(
            slowFetch,
            'https://example.invalid',
            {},
            onSlowHeaders,
          );
          await jest.advanceTimersByTimeAsync(29_999);
          expect(onSlowHeaders).not.toHaveBeenCalled();
          await jest.advanceTimersByTimeAsync(1);
          expect(onSlowHeaders).toHaveBeenCalledWith(30_000);
          resolveFetch(new Response('{"ok":true}'));
          await expect(running).resolves.toBeInstanceOf(Response);
        },
      );
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('local-llm headers timeout', () => {
  it('local-llm 模型使用不低于 360s 的响应头预算，不被 60s 连接上限截断', async () => {
    await withEnvAsync(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0',
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
      },
      async () => {
        expect(resolveLocalLlmHeadersTimeoutMs('local-llm:qwen2.5-0.5b')).toBe(360_000);
        expect(resolveLocalLlmHeadersTimeoutMs('qwen2.5-0.5b')).toBeUndefined();
      },
    );
  });

  it('timeout override 优先于 60s 连接上限并覆盖长预填充等待', async () => {
    jest.useFakeTimers();
    try {
      await withEnvAsync(
        {
          YUNA_API_TIMEOUT_MS: undefined,
          YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '50',
          YUNA_AGENT_STREAM_IDLE_MS: undefined,
          YUNA_LLM_CONNECT_TIMEOUT_MS: undefined,
        },
        async () => {
          const running = fetchWithHeadersTimeout(
            abortAwareHangingFetch,
            'https://example.invalid',
            {},
            undefined,
            360_000,
          );
          const pending = expect(running).rejects.toThrow('headers timeout after 360000ms');
          let settled = false;
          void running.then(
            () => {
              settled = true;
            },
            () => {
              settled = true;
            },
          );
          await jest.advanceTimersByTimeAsync(359_999);
          expect(settled).toBe(false);
          await jest.advanceTimersByTimeAsync(1);
          await pending;
        },
      );
    } finally {
      jest.useRealTimers();
    }
  });
});
