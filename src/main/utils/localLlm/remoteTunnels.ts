/**
 * 租用实例隧道登记：经 ssh -L 把实例上的 llama-server 端口映射到本地端口并探活。
 */
import net from 'node:net';
import type { ScriptRunner } from './remoteSsh';
import type { RemoteTunnelInfo as RemoteTunnel } from '../../../shared/localLlm/remoteTunnels';

// 隧道运行进程
export interface TunnelProcess {
  kill(): void;
  // 永不 reject
  exited: Promise<{ code: number | null; stderr: string }>;
}

// 能开隧道的运行器
export interface TunnelRunner extends ScriptRunner {
  tunnel(rentalId: number, localPort: number, remotePort: number): TunnelProcess;
}

// 登记依赖
export interface RemoteTunnelDeps {
  runner: TunnelRunner;
  // 空闲本地端口
  pickPort?: () => Promise<number>;
  // 健康检查
  checkHealth?: (port: number) => Promise<boolean>;
  // 探活节奏（测试用）
  probe?: { attempts: number; delayMs: number };
  now?: () => number;
}

// 取一个空闲本地端口
async function freePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

// 默认健康检查
async function defaultHealth(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

// 隧道登记表
export class RemoteTunnelRegistry {
  private readonly entries = new Map<string, { info: RemoteTunnel; proc: TunnelProcess }>();

  constructor(private readonly deps: RemoteTunnelDeps) {}

  // 列出全部隧道
  list(): RemoteTunnel[] {
    return [...this.entries.values()].map((entry) => ({ ...entry.info }));
  }

  // 按名字找可用的隧道
  find(name: string): RemoteTunnel | null {
    for (const entry of this.entries.values()) {
      if (entry.info.name === name && entry.info.status === 'ready') return { ...entry.info };
    }
    return null;
  }

  // 打开一条隧道并探活（最多 probe.attempts 次）
  async open(instanceId: number, remotePort: number, name: string): Promise<RemoteTunnel> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name)) {
      throw new Error('Not a valid tunnel name.');
    }
    const key = `${instanceId}:${remotePort}`;
    const existing = this.entries.get(key);
    if (existing) return { ...existing.info };
    const port = await (this.deps.pickPort ?? freePort)();
    const proc = this.deps.runner.tunnel(instanceId, port, remotePort);
    const now = this.deps.now ?? Date.now;
    const info: RemoteTunnel = {
      key,
      instanceId,
      name,
      localPort: port,
      remotePort,
      status: 'opening',
      createdAt: now(),
    };
    this.entries.set(key, { info, proc });
    void proc.exited.then(() => {
      const entry = this.entries.get(key);
      if (entry && entry.info.status !== 'down') entry.info.status = 'down';
    });
    const probe = this.deps.probe ?? { attempts: 30, delayMs: 500 };
    const check = this.deps.checkHealth ?? defaultHealth;
    for (let i = 0; i < probe.attempts; i += 1) {
      if (info.status === 'down') break;
      if (await check(port)) {
        info.status = 'ready';
        return { ...info };
      }
      await new Promise((resolve) => setTimeout(resolve, probe.delayMs));
    }
    if (info.status !== 'down') info.status = 'down';
    return { ...info };
  }

  // 关闭一条隧道
  close(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    entry.proc.kill();
    this.entries.delete(key);
    return true;
  }
}
