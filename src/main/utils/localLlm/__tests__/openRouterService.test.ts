/**
 * OpenRouter 服务测试：假 fetch + 假 safeStorage 下的密钥、目录、模型与选项。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OpenRouterService, parseCloudModel } from '../openRouterService';

describe('OpenRouterService', () => {
  it('解析模型、保存密钥、读取目录并管理模型与选项', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openrouter-'));
    try {
      const fetchImpl = jest.fn(async (url: string) => {
        if (url.endsWith('/key')) {
          return { ok: true, json: async () => ({ data: { label: 'k', limit_remaining: 5 } }) };
        }
        return {
          ok: true,
          json: async () => ({
            data: [
              {
                id: 'a/b',
                name: 'AB',
                context_length: 100000,
                pricing: { prompt: '0.000001', completion: '0.000002' },
                supported_parameters: ['temperature'],
              },
            ],
          }),
        };
      }) as unknown as typeof fetch;
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(`enc:${text}`),
        decryptString: (data: Buffer) => data.toString().replace(/^enc:/, ''),
      };
      const service = new OpenRouterService({ dir: root, fetchImpl, safeStorage });
      expect((await service.getState()).models).toEqual([]);
      const keyed = await service.setKey('sk-test');
      expect(keyed.keySaved).toBe(true);
      expect(keyed.key).toMatchObject({ label: 'k', limitRemaining: 5 });
      const catalog = await service.catalog(false);
      expect(catalog.models).toHaveLength(1);
      expect(catalog.models[0].prices.prompt).toBe(1);
      const added = await service.addModel('a/b');
      expect(added.models).toHaveLength(1);
      expect(added.models[0].contextLimit).toBe(32768);
      const updated = await service.updateModel('a/b', { contextLimit: 10 });
      expect(updated.models[0].contextLimit).toBe(2048);
      expect((await service.setOptions({ dailyLimitUsd: 2 })).options.dailyLimitUsd).toBe(2);
      expect((await service.removeModel('a/b')).models).toEqual([]);
      expect(parseCloudModel({ id: 'x' })).toMatchObject({ slug: 'x', free: true });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('对话请求按 usage 累计花费，超限后返回 cloud_limit', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openrouter-'));
    try {
      const fetchImpl = jest.fn(async (url: string) => {
        if (url.endsWith('/key')) {
          return { ok: true, json: async () => ({ data: { label: 'k' } }) };
        }
        if (url.endsWith('/models')) {
          return {
            ok: true,
            json: async () => ({
              data: [
                {
                  id: 'a/b',
                  context_length: 8000,
                  pricing: { prompt: '0.000001', completion: '0.000002' },
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ({
            choices: [{ index: 0, message: { role: 'assistant', content: 'hi' } }],
            usage: { prompt_tokens: 1000, completion_tokens: 500 },
          }),
        };
      }) as unknown as typeof fetch;
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(`enc:${text}`),
        decryptString: (data: Buffer) => data.toString().replace(/^enc:/, ''),
      };
      const service = new OpenRouterService({ dir: root, fetchImpl, safeStorage });
      await service.setKey('sk-test');
      await service.catalog(true);
      await service.addModel('a/b');
      const result = await service.chat({ model: 'a/b', messages: [] });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.cost).toBe(2000);
      expect((await service.getState()).spend.spent).toBe(2000);
      await service.setOptions({ dailyLimitUsd: 0.0001 });
      const limited = await service.chat({ model: 'a/b', messages: [] });
      expect(limited).toMatchObject({ ok: false, kind: 'cloud_limit' });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('流式对话转发原始 SSE 并按 usage 记花费', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openrouter-'));
    try {
      const sse = new TextEncoder().encode(
        'data: {"choices":[{"delta":{"content":"par"}}]}\n\ndata: {"choices":[{"delta":{"content":"tial"}}],"usage":{"prompt_tokens":1000,"completion_tokens":500}}\n\ndata: [DONE]\n\n',
      );
      const fetchImpl = jest.fn(async (url: string) => {
        if (url.endsWith('/key')) return { ok: true, json: async () => ({ data: { label: 'k' } }) };
        if (url.endsWith('/models')) {
          return {
            ok: true,
            json: async () => ({
              data: [{ id: 'a/b', context_length: 8000, pricing: { prompt: '0.000001', completion: '0.000002' } }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          body: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(sse);
              controller.close();
            },
          }),
        } as unknown as Response;
      }) as unknown as typeof fetch;
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (text: string) => Buffer.from(`enc:${text}`),
        decryptString: (data: Buffer) => data.toString().replace(/^enc:/, ''),
      };
      const service = new OpenRouterService({ dir: root, fetchImpl, safeStorage });
      await service.setKey('sk');
      await service.catalog(true);
      await service.addModel('a/b');
      const chunks: number[] = [];
      const result = await service.chatStream({ model: 'a/b', messages: [] }, (chunk) => {
        chunks.push(chunk.length);
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.cost).toBe(2000);
      expect(chunks.length).toBeGreaterThan(0);
      expect((await service.getState()).spend.spent).toBe(2000);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('网络错误与 429/5xx 按退避重试后成功', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'openrouter-'));
    try {
      let attempt = 0;
      const fetchImpl = jest.fn(async (url: string) => {
        if (url.endsWith('/key')) return { ok: true, json: async () => ({ data: { label: 'k' } }) };
        if (url.endsWith('/models')) {
          return { ok: true, json: async () => ({ data: [{ id: 'a/b', context_length: 8000, pricing: {} }] }) };
        }
        attempt += 1;
        if (attempt === 1) throw new Error('network down');
        if (attempt === 2) return { ok: false, status: 503, headers: new Headers(), json: async () => ({}) } as unknown as Response;
        return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: 'ok' } }] }) };
      }) as unknown as typeof fetch;
      const safeStorage = { isEncryptionAvailable: () => true, encryptString: (t: string) => Buffer.from(`enc:${t}`), decryptString: (b: Buffer) => b.toString().replace(/^enc:/, '') };
      const sleeps: number[] = [];
      const service = new OpenRouterService({
        dir: root,
        fetchImpl,
        safeStorage,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      });
      await service.setKey('sk');
      await service.catalog(true);
      await service.addModel('a/b');
      const result = await service.chat({ model: 'a/b', messages: [] });
      expect(result.ok).toBe(true);
      expect(attempt).toBe(3);
      expect(sleeps).toEqual([1000, 4000]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
