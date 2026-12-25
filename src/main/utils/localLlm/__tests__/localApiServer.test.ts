/**
 * 本地 API 服务器测试：/v1/models、/v1/chat/completions、Anthropic /v1/messages、鉴权与未知模型。
 * @jest-environment node
 */
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import { DEFAULT_API_SERVER_SETTINGS } from '../../../../shared/localLlm/apiServer';
import { LocalApiServer } from '../localApiServer';

describe('LocalApiServer', () => {
  it('提供 models 与 chat completions，并做鉴权', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: { id: 'x', choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }] },
    }));
    const snapshot = {
      instances: [{ id: 'inst-1', modelId: 'm1', state: 'ready' }],
      models: [{ id: 'm1', contextLength: 8192 }],
    } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
    };
    const server = new LocalApiServer({ service: service as never });
    const status = await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0, apiKey: 'secret' });
    try {
      expect(status.running).toBe(true);
      const base = `http://127.0.0.1:${status.port}`;
      expect((await fetch(`${base}/v1/models`)).status).toBe(401);
      const models = await fetch(`${base}/v1/models`, { headers: { Authorization: 'Bearer secret' } });
      expect(models.status).toBe(200);
      expect(((await models.json()) as { data: { id: string }[] }).data[0].id).toBe('m1');
      const ok = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'm1', messages: [{ role: 'user', content: 'hi' }] }),
      });
      expect(ok.status).toBe(200);
      const body = (await ok.json()) as { choices: { message: { content: string } }[] };
      expect(body.choices[0].message.content).toBe('hi');
      const unknown = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'nope', messages: [] }),
      });
      expect(unknown.status).toBe(404);
      // 传统补全端点与模型别名 / 单模型查询
      const legacy = await fetch(`${base}/v1/completions`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'm1', prompt: 'hi' }),
      });
      expect(legacy.status).toBe(200);
      const legacyBody = (await legacy.json()) as { object: string; choices: { text: string }[] };
      expect(legacyBody.object).toBe('text_completion');
      expect(legacyBody.choices[0].text).toBe('hi');
      const alias = await fetch(`${base}/models`, { headers: { Authorization: 'Bearer secret' } });
      expect(alias.status).toBe(200);
      const one = await fetch(`${base}/v1/models/m1`, { headers: { Authorization: 'Bearer secret' } });
      expect(one.status).toBe(200);
      expect(((await one.json()) as { id: string }).id).toBe('m1');
      const noPrompt = await fetch(`${base}/v1/completions`, {
        method: 'POST',
        headers: { Authorization: 'Bearer secret', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'm1' }),
      });
      expect(noPrompt.status).toBe(400);
      expect(server.getLogs().length).toBeGreaterThan(0);
    } finally {
      await server.stop();
    }
  });

  it('提供 Anthropic /v1/messages（非流式 / 流式）与 count_tokens', async () => {
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: {
        choices: [{ index: 0, message: { role: 'assistant', content: 'answer' }, finish_reason: 'length' }],
        usage: { prompt_tokens: 12, completion_tokens: 7 },
      },
    }));
    const chatCompletionsStream = jest.fn(async () => ({
      ok: true as const,
      value: {
        response: {} as Response,
        cancel: async () => undefined,
        stream: new ReadableStream<Uint8Array>({
          start(controller) {
            const enc = new TextEncoder();
            controller.enqueue(
              enc.encode(
                'data: {"choices":[{"delta":{"content":"par"}}]}\n\ndata: {"choices":[{"delta":{"content":"tial"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
              ),
            );
            controller.close();
          },
        }),
      },
    }));
    const snapshot = {
      instances: [{ id: 'inst-1', modelId: 'm1', state: 'ready' }],
      models: [{ id: 'm1', contextLength: 8192 }],
    } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions, chatCompletionsStream }) as never }),
    };
    const server = new LocalApiServer({ service: service as never });
    const status = await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
    try {
      const base = `http://127.0.0.1:${status.port}`;
      const headers = { 'Content-Type': 'application/json' };
      const res = await fetch(`${base}/v1/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: 'm1',
          system: 'be brief',
          max_tokens: 64,
          messages: [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
        }),
      });
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        type: string;
        content: { type: string; text: string }[];
        stop_reason: string;
        usage: { input_tokens: number; output_tokens: number };
      };
      expect(json.type).toBe('message');
      expect(json.content[0]).toEqual({ type: 'text', text: 'answer' });
      expect(json.stop_reason).toBe('max_tokens');
      expect(json.usage).toEqual({ input_tokens: 12, output_tokens: 7 });
      const call = (chatCompletions.mock.calls[0] as unknown as [{ model: string; messages: { role: string; content: string }[]; max_tokens: number }])[0];
      expect(call.messages[0]).toEqual({ role: 'system', content: 'be brief' });
      expect(call.max_tokens).toBe(64);
      const stream = await fetch(`${base}/v1/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: 'm1', max_tokens: 16, stream: true, messages: [{ role: 'user', content: 'go' }] }),
      });
      expect(stream.headers.get('content-type')).toContain('text/event-stream');
      const sse = await stream.text();
      expect(sse).toContain('event: message_start');
      expect(sse).toContain('"text_delta"');
      expect(sse).toContain('"text":"par"');
      expect(sse).toContain('"text":"tial"');
      expect(sse).toContain('event: message_stop');
      const counted = await fetch(`${base}/v1/messages/count_tokens`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ messages: [{ role: 'user', content: 'a'.repeat(40) }] }),
      });
      expect(((await counted.json()) as { input_tokens: number }).input_tokens).toBe(10);
      const bad = await fetch(`${base}/v1/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: 'm1', messages: [{ role: 'user', content: [{ type: 'image', source: {} }] }] }),
      });
      expect(bad.status).toBe(400);
    } finally {
      await server.stop();
    }
  });

  it('IDE 云端复合引用经云适配转发（列表 / 非流 / 流式）', async () => {
    const snapshot = { instances: [], models: [] } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => null }),
    };
    const modelKey = 'ide-cloud/prov-a/entry-b';
    const cloud = {
      listModels: async () => [{ id: modelKey }],
      chat: jest.fn(async () => ({ ok: true, value: { id: 'x', choices: [{ message: { content: 'cloud' } }] } })),
      chatStream: jest.fn(async (_body: Record<string, unknown>, onChunk: (c: Uint8Array) => void) => {
        onChunk(new TextEncoder().encode('data: hi\n\n'));
        return { ok: true };
      }),
    };
    const server = new LocalApiServer({ service: service as never, cloud: cloud as never });
    const status = await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
    try {
      const base = `http://127.0.0.1:${status.port}`;
      const models = await fetch(`${base}/v1/models`);
      const list = (await models.json()) as { data: { id: string }[] };
      expect(list.data.some((m) => m.id === modelKey)).toBe(true);
      const chat = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelKey, messages: [{ role: 'user', content: 'q' }] }),
      });
      expect(chat.status).toBe(200);
      const body = (await chat.json()) as { choices: { message: { content: string } }[] };
      expect(body.choices[0].message.content).toBe('cloud');
      expect((cloud.chat as jest.Mock).mock.calls[0][0].model).toBe(modelKey);
      const stream = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: modelKey, stream: true, messages: [] }),
      });
      expect(stream.headers.get('content-type')).toContain('text/event-stream');
      expect(await stream.text()).toBe('data: hi\n\n');
    } finally {
      await server.stop();
    }
  });

  it('vast/ 模型经租用适配转发', async () => {
    const snapshot = { instances: [], models: [] } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => null }),
    };
    const remote = {
      listModels: async () => [{ id: 'vast/inst5' }],
      chat: jest.fn(async () => ({ ok: true, value: { id: 'r', choices: [{ message: { content: 'rental' } }] } })),
      chatStream: jest.fn(async (_id: string, _body: Record<string, unknown>, onChunk: (c: Uint8Array) => void) => {
        onChunk(new TextEncoder().encode('data: go\n\n'));
        return { ok: true };
      }),
    };
    const server = new LocalApiServer({ service: service as never, remote: remote as never });
    const status = await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
    try {
      const base = `http://127.0.0.1:${status.port}`;
      const models = await fetch(`${base}/v1/models`);
      const list = (await models.json()) as { data: { id: string; owned_by: string }[] };
      expect(list.data.some((m) => m.id === 'vast/inst5' && m.owned_by === 'rental')).toBe(true);
      const chat = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'vast/inst5', messages: [{ role: 'user', content: 'q' }] }),
      });
      const body = (await chat.json()) as { choices: { message: { content: string } }[] };
      expect(body.choices[0].message.content).toBe('rental');
      const stream = await fetch(`${base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'vast/inst5', stream: true, messages: [] }),
      });
      expect(await stream.text()).toBe('data: go\n\n');
    } finally {
      await server.stop();
    }
  });

  it('提供 /health 与 /v1/tokenize（透传就绪实例）', async () => {
    const snapshot = {
      instances: [{ id: 'i1', state: 'ready' }],
      models: [{ id: 'm1' }],
    } as unknown as LocalLlmSnapshot;
    const service = {
      getSnapshot: () => snapshot,
      refreshInstances: async () => undefined,
      loadInstance: async () => ({ fault: null }),
      getSupervisor: () => ({ getHttpClient: () => ({ baseUrl: 'http://127.0.0.1:9099' }) }),
    };
    const upstreamFetch = jest.fn(async (url: string) => {
      if (String(url).endsWith('/tokenize')) {
        return { ok: true, json: async () => ({ tokens: [1, 2, 3], token_count: 3 }) } as never;
      }
      return { ok: false, status: 404, json: async () => ({}) } as never;
    });
    const realFetch = global.fetch;
    (global as { fetch: unknown }).fetch = upstreamFetch;
    const server = new LocalApiServer({ service: service as never });
    try {
      const status = await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
      const base = `http://127.0.0.1:${status.port}`;
      const health = await (await realFetch(`${base}/health`)).json();
      expect(health).toMatchObject({ status: 'ok', instances: 1 });
      const tok = await realFetch(`${base}/v1/tokenize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'hello world' }),
      });
      const tokBody = (await tok.json()) as { token_count: number };
      expect(tokBody.token_count).toBe(3);
      expect(upstreamFetch).toHaveBeenCalled();
      const bad = await realFetch(`${base}/v1/tokenize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(bad.status).toBe(400);
      await server.stop();
    } finally {
      (global as { fetch: unknown }).fetch = realFetch;
    }
  });
});
