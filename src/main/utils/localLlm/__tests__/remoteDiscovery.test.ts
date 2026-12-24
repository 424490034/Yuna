/**
 * 租卡远程模型发现与自动连接测试。
 */
import { discoverRemoteModels, listReadyRemoteModelOptions } from '../remoteDiscovery';
import { bindRemoteRuntime, type RemoteRuntime } from '../remoteRuntime';
import type { LocalLlmService } from '../LocalLlmService';

function fakeRuntime(readyTunnels: Array<{ name: string; localPort: number; instanceId: number }>): RemoteRuntime {
  const list = readyTunnels.map((t) => ({
    key: `${t.instanceId}:8080`,
    instanceId: t.instanceId,
    name: t.name,
    localPort: t.localPort,
    remotePort: 8080,
    status: 'ready' as const,
    createdAt: Date.now(),
  }));
  return {
    tunnels: {
      list: () => list,
      open: async () => list[0],
    },
    vast: { rentals: async () => ({ app: [], attached: [] }), refreshRental: async () => null },
  } as unknown as RemoteRuntime;
}

describe('remoteDiscovery 租卡模型列表', () => {
  afterEach(() => bindRemoteRuntime(null));

  it('无隧道时返回空列表', async () => {
    bindRemoteRuntime(() => fakeRuntime([]));
    const models = await listReadyRemoteModelOptions(fakeRuntime([]));
    expect(models).toEqual([]);
    const viaService = await discoverRemoteModels({} as LocalLlmService, { autoConnect: false });
    expect(viaService).toEqual([]);
  });

  it('已就绪隧道生成 vast/ 前缀模型 ID（远端不可达时回落隧道名）', async () => {
    const rt = fakeRuntime([{ name: 'srv9001', localPort: 59999, instanceId: 9001 }]);
    const models = await listReadyRemoteModelOptions(rt);
    expect(models).toHaveLength(1);
    expect(models[0].id).toBe('vast/srv9001');
    expect(models[0].label).toContain('租卡实例');
  });
});
