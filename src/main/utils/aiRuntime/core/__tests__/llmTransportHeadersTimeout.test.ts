/**
 * @jest-environment node
 */
// info 请求级首包超时测试：超时触发可重试分类、用户中止不误报、响应头返回后解除、0 显式关闭
import {
  fetchWithHeadersTimeout,
  isRetryableTransportError,
  resolveHeadersTimeoutMs,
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

// info 永不返回响应头的挂起 fetch 替身
const hangingFetch = (() => new Promise<Response>(() => {})) as FetchStub;

describe('resolveHeadersTimeoutMs', () => {
  it('缺省取首事件预算同口径：max(300s 下限, 空闲预算)', () => {
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
      },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(900_000);
      },
    );
    withEnv(
      {
        YUNA_API_TIMEOUT_MS: undefined,
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
        YUNA_AGENT_STREAM_IDLE_MS: '120000',
      },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(300_000);
      },
    );
  });

  it('YUNA_API_TIMEOUT_MS 部署级覆盖优先；首包 env 兼容其次（0 显式关闭）', () => {
    withEnv(
      { YUNA_API_TIMEOUT_MS: '30000', YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '60000' },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(30_000);
      },
    );
    withEnv(
      { YUNA_API_TIMEOUT_MS: undefined, YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '60000' },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(60_000);
      },
    );
    withEnv(
      { YUNA_API_TIMEOUT_MS: undefined, YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0' },
      () => {
        expect(resolveHeadersTimeoutMs()).toBe(0);
      },
    );
  });
});

describe('fetchWithHeadersTimeout', () => {
  it('响应头超时触发：错误含 timeout 关键词且可重试分类', async () => {
    withEnv({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '50' }, async () => {
      let caught: unknown;
      try {
        await fetchWithHeadersTimeout(hangingFetch, 'https://example.invalid', {});
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as Error).message).toContain('headers timeout');
      expect(isRetryableTransportError(caught)).toBe(true);
    });
  });

  it('用户中止不误报超时：保持原始 AbortError 语义', async () => {
    withEnv({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '5000' }, async () => {
      const controller = new AbortController();
      // info 监听外部 signal 的 fetch 替身：中止即以 AbortError 拒绝
      const abortAwareFetch: FetchStub = (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      const running = fetchWithHeadersTimeout(abortAwareFetch, 'https://example.invalid', {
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
    withEnv({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '100' }, async () => {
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

  it('预算显式 0（关闭）：不装兜底定时器，挂起请求不被中止', async () => {
    withEnv({ YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0' }, async () => {
      let settled = false;
      const running = fetchWithHeadersTimeout(hangingFetch, 'https://example.invalid', {});
      void running.catch(() => {}).finally(() => {
        settled = true;
      });
      await delay(100);
      expect(settled).toBe(false);
    });
  });
});
