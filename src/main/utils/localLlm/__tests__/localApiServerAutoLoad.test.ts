/**
 * 本地 API 服务器自动加载门控与空闲卸载行为测试。
 */
import http from 'node:http';
import { LocalApiServer } from '../localApiServer';
import { DEFAULT_API_SERVER_SETTINGS, type ApiServerSettings } from '../../../../shared/localLlm/apiServer';
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';

// 最小快照桩
function snapshotWithInstances(instances: Array<{ id: string; modelId: string; state: 'ready' | 'unloaded' }>): LocalLlmSnapshot {
  return {
    revision: 1,
    models: [
      { id: 'm-a', displayName: 'A', loadable: true },
      { id: 'm-b', displayName: 'B', loadable: true },
    ],
    instances: instances.map((i) => ({ ...i, canUnload: true })),
  } as unknown as LocalLlmSnapshot;
}

// 发聊天请求辅助
function postChat(port: number, model: string): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify({ model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 4 });
    const req = http.request(
      { host: '127.0.0.1', port, path: '/v1/chat/completions', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, body: JSON.parse(data) as Record<string, unknown> });
          } catch {
            resolve({ status: res.statusCode ?? 0, body: { raw: data } });
          }
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

describe('LocalApiServer 自动加载与空闲卸载', () => {
  it('autoLoadOnRequest=false 时未加载模型返回 409，不误用已加载的其它模型', async () => {
    const snap = snapshotWithInstances([{ id: 'ia', modelId: 'm-a', state: 'ready' }]);
    const loadInstance = jest.fn();
    const server = new LocalApiServer({
      service: {
        getSnapshot: () => snap,
        refreshInstances: jest.fn(),
        loadInstance,
        getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions: jest.fn() }) as never }),
      },
    });
    await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0, autoLoadOnRequest: false } as ApiServerSettings);
    try {
      const port = server.status().port as number;
      const res = await postChat(port, 'm-b');
      expect(res.status).toBe(409);
      expect(loadInstance).not.toHaveBeenCalled();
    } finally {
      await server.stop();
    }
  });

  it('自动加载未真正就绪时返回 503，不继续转发', async () => {
    const snap = snapshotWithInstances([{ id: 'ia', modelId: 'm-a', state: 'ready' }]);
    const loadInstance = jest.fn(async () => ({ fault: { code: 'engine_error' } }));
    const chatCompletions = jest.fn();
    const server = new LocalApiServer({
      loadTimeoutMs: 50,
      service: {
        getSnapshot: () => snap,
        refreshInstances: jest.fn(),
        loadInstance,
        getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
      },
    });
    await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
    try {
      const port = server.status().port as number;
      const res = await postChat(port, 'm-b');
      expect(res.status).toBe(503);
      expect(loadInstance).toHaveBeenCalledTimes(1);
      expect(chatCompletions).not.toHaveBeenCalled();
    } finally {
      await server.stop();
    }
  });

  it('并发请求同未加载模型只触发一次串行加载并在就绪后返回', async () => {
    const snap = snapshotWithInstances([]);
    let ready = false;
    const loadInstance = jest.fn(async () => {
      await new Promise((r) => setTimeout(r, 50));
      ready = true;
      snap.instances.push({ id: 'ib', modelId: 'm-b', state: 'ready', canUnload: true } as never);
      return { fault: null };
    });
    const chatCompletions = jest.fn(async () => ({
      ok: true as const,
      value: { choices: [{ message: { content: 'ok' } }] },
    }));
    const server = new LocalApiServer({
      service: {
        getSnapshot: () => snap,
        refreshInstances: jest.fn(),
        loadInstance,
        getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
      },
    });
    await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0 });
    try {
      const port = server.status().port as number;
      const [r1, r2] = await Promise.all([postChat(port, 'm-b'), postChat(port, 'm-b')]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      expect(loadInstance).toHaveBeenCalledTimes(1);
      expect(ready).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('空闲卸载在超过阈值且无在途请求时调用 unloadInstance', async () => {
    const nowValue = 1_000_000;
    let currentNow = nowValue;
    const unloadInstance = jest.fn(async () => undefined);
    const snap = snapshotWithInstances([{ id: 'ia', modelId: 'm-a', state: 'ready' }]);
    const server = new LocalApiServer({
      service: {
        getSnapshot: () => snap,
        refreshInstances: jest.fn(),
        loadInstance: jest.fn(),
        unloadInstance,
        getSupervisor: () => ({ getHttpClient: () => null }),
      },
      now: () => currentNow,
    });
    // 设置 1 分钟空闲阈值，手动推进内部定时器逻辑
    await server.start({ ...DEFAULT_API_SERVER_SETTINGS, port: 0, idleUnloadMinutes: 1 });
    try {
      currentNow = nowValue + 2 * 60_000;
      // 直接调用私有方法进行确定性验证
      await (server as unknown as { maybeIdleUnload: () => Promise<void> }).maybeIdleUnload();
      expect(unloadInstance).toHaveBeenCalledWith({ instanceId: 'ia', force: false });
    } finally {
      await server.stop();
    }
  });
});
