/**
 * 图片预处理 worker 宿主单测：消息往返、错误上抛与安全回退。
 *
 * @jest-environment node
 */

import {
  createImagePreprocessWorker,
  preprocessImageWithFallback,
  type ImageWorkerHandle,
} from '../imagePreprocessWorker';
import type { ImagePreprocessResult } from '../imagePreprocessCore';

/** 读取消息中的请求 id */
function readId(message: unknown): string | null {
  if (!message || typeof message !== 'object') {
    return null;
  }
  const record = message as Record<string, unknown>;
  return typeof record.id === 'string' ? record.id : null;
}

/** 假 worker：按 reply 生成回复 */
class FakeWorker implements ImageWorkerHandle {
  /** 已发送消息 */
  readonly sent: unknown[] = [];
  /** 是否终止 */
  terminated = false;
  /** 消息监听器 */
  #messageListeners: Array<(value: unknown) => void> = [];
  /** 回复生成器 */
  #reply: (id: string) => unknown;

  constructor(reply: (id: string) => unknown) {
    this.#reply = reply;
  }

  on(event: 'message', listener: (value: unknown) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'exit', listener: (code: number) => void): void;
  on(
    event: 'message' | 'error' | 'exit',
    listener: ((value: unknown) => void) | ((error: Error) => void) | ((code: number) => void),
  ): void {
    if (event === 'message') {
      this.#messageListeners.push(listener as (value: unknown) => void);
    }
  }

  postMessage(message: unknown): void {
    this.sent.push(message);
    const id = readId(message);
    if (!id) {
      return;
    }
    const reply = this.#reply(id);
    setTimeout(() => {
      for (const listener of this.#messageListeners) {
        listener(reply);
      }
    }, 0);
  }

  terminate(): Promise<unknown> {
    this.terminated = true;
    return Promise.resolve();
  }
}

describe('图片预处理 worker 宿主', () => {
  it('worker 成功结果反序列化为 Buffer 并保留字段', async () => {
    const fake = new FakeWorker((id) => ({
      id,
      ok: true,
      result: {
        ok: true,
        mimeType: 'image/png',
        buffer: new Uint8Array([7, 8, 9]),
        width: 2,
        height: 3,
        reencoded: true,
      },
    }));
    const host = createImagePreprocessWorker({ createWorker: () => fake });
    const result = await host.run(Buffer.from([1, 2, 3]), 1024);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.buffer).toEqual(Buffer.from([7, 8, 9]));
      expect(result.mimeType).toBe('image/png');
      expect(result.width).toBe(2);
      expect(result.reencoded).toBe(true);
    }
    await host.dispose();
    expect(fake.terminated).toBe(true);
  });

  it('worker 返回失败类型时原样上抛失败结果', async () => {
    const fake = new FakeWorker((id) => ({
      id,
      ok: true,
      result: { ok: false, kind: 'decode_failed', detail: 'boom' },
    }));
    const host = createImagePreprocessWorker({ createWorker: () => fake });
    const result = await host.run(Buffer.from([1]), 1024);
    expect(result).toEqual({ ok: false, kind: 'decode_failed', detail: 'boom' });
    await host.dispose();
  });

  it('worker 返回错误消息时 reject', async () => {
    const fake = new FakeWorker((id) => ({ id, ok: false, error: 'sharp boom' }));
    const host = createImagePreprocessWorker({ createWorker: () => fake });
    await expect(host.run(Buffer.from([1]), 1024)).rejects.toThrow('sharp boom');
    await host.dispose();
  });
});

describe('图片预处理安全回退', () => {
  it('worker 失败时回退主进程算法', async () => {
    const fallback: ImagePreprocessResult = {
      ok: true,
      mimeType: 'image/jpeg',
      buffer: Buffer.from('fallback'),
      width: 1,
      height: 1,
      reencoded: true,
    };
    const fallbackFn = jest.fn().mockResolvedValue(fallback);
    const warn = jest.fn();
    const result = await preprocessImageWithFallback(
      Buffer.from([1]),
      undefined,
      {
        run: async () => {
          throw new Error('worker down');
        },
        fallback: fallbackFn,
        warn,
      },
    );
    expect(fallbackFn).toHaveBeenCalledWith(Buffer.from([1]), undefined);
    expect(warn).toHaveBeenCalled();
    expect(result).toEqual(fallback);
  });

  it('worker 成功时不触发回退', async () => {
    const workerResult: ImagePreprocessResult = {
      ok: true,
      mimeType: 'image/png',
      buffer: Buffer.from('worker'),
      width: 1,
      height: 1,
      reencoded: false,
    };
    const fallbackFn = jest.fn();
    const result = await preprocessImageWithFallback(
      Buffer.from([1]),
      undefined,
      {
        run: async () => workerResult,
        fallback: fallbackFn,
      },
    );
    expect(fallbackFn).not.toHaveBeenCalled();
    expect(result).toEqual(workerResult);
  });
});
