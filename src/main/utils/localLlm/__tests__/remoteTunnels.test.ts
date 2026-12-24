/**
 * 隧道登记测试：探活成功 / 失败与退出标记、去重与关闭。
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import { RemoteTunnelRegistry, type TunnelProcess, type TunnelRunner } from '../remoteTunnels';

// 构造运行器替身
function fakeRunner(onTunnel?: (local: number, remote: number) => void): TunnelRunner & {
  exits: Map<number, () => void>;
} {
  const exits = new Map<number, () => void>();
  const emitter = new EventEmitter();
  return {
    exits,
    run: async () => ({ code: 0, stdout: '', stderr: '' }),
    tunnel: (_id, localPort) => {
      onTunnel?.(localPort, 0);
      const proc: TunnelProcess = {
        kill: () => emitter.emit('exit'),
        exited: new Promise((resolve) => emitter.once('exit', () => resolve({ code: null, stderr: '' }))),
      };
      exits.set(localPort, () => emitter.emit('exit'));
      return proc;
    },
  };
}

describe('remoteTunnels', () => {
  it('探活成功后标记 ready，退出后标记 down', async () => {
    const runner = fakeRunner();
    const registry = new RemoteTunnelRegistry({
      runner,
      pickPort: async () => 18080,
      checkHealth: async () => true,
      probe: { attempts: 3, delayMs: 1 },
      now: () => 42,
    });
    const tunnel = await registry.open(5, 8080, 'inst5');
    expect(tunnel.status).toBe('ready');
    expect(tunnel.localPort).toBe(18080);
    expect(registry.find('inst5')).not.toBeNull();
    // 进程退出 → down
    runner.exits.get(18080)?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(registry.find('inst5')).toBeNull();
    expect(registry.list()[0].status).toBe('down');
  });

  it('探活失败标记 down；重复打开返回同一条；close 移除', async () => {
    const runner = fakeRunner();
    const registry = new RemoteTunnelRegistry({
      runner,
      pickPort: async () => 18081,
      checkHealth: async () => false,
      probe: { attempts: 2, delayMs: 1 },
    });
    const first = await registry.open(6, 8080, 'inst6');
    expect(first.status).toBe('down');
    const again = await registry.open(6, 8080, 'inst6');
    expect(again.key).toBe(first.key);
    expect(await registry.close(first.key)).toBe(true);
    expect(registry.list()).toHaveLength(0);
  });

  it('非法名字直接报错', async () => {
    const registry = new RemoteTunnelRegistry({ runner: fakeRunner() });
    await expect(registry.open(1, 8080, 'bad name')).rejects.toThrow(/tunnel name/);
  });
});
