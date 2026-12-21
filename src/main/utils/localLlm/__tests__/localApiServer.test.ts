/**
 * 本地 API 服务器测试：/v1/models、/v1/chat/completions、鉴权与未知模型。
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
      expect(server.getLogs().length).toBeGreaterThan(0);
    } finally {
      await server.stop();
    }
  });
});
