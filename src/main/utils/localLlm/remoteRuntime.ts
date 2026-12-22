/**
 * 主进程共享的租用实例运行时：vast/<name> 模型经隧道直连实例上的 llama-server，
 * 供各模式（Coding / Writing / Adventure / RE）与 API 服务器复用。
 */
import path from 'node:path';
import { safeStorage } from 'electron';
import { SshRunner } from './remoteSsh';
import { RemoteTunnelRegistry } from './remoteTunnels';
import { VastService } from './vastService';
import type { RemoteTunnelInfo } from '../../../shared/localLlm/remoteTunnels';

// 服务外壳（只需要配置目录）
export interface RemoteRuntimeService {
  getConfigFilePath?: () => string;
}

// 租用运行时
export interface RemoteRuntime {
  // vast.ai 面板服务
  vast: VastService;
  // ssh 运行器
  ssh: SshRunner;
  // 隧道登记
  tunnels: RemoteTunnelRegistry;
  // 按隧道名调用实例服务（OpenAI 形状）
  chat: (
    name: string,
    body: Record<string, unknown>,
  ) => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>;
  // 按隧道名流式调用，原始 SSE 转发
  chatStream: (
    name: string,
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
  ) => Promise<{ ok: boolean; error?: string }>;
}

// 单例
let singleton: RemoteRuntime | null = null;
// 处理器绑定的运行时工厂（与各路由共享同一批单例）
let bound: ((service: RemoteRuntimeService) => RemoteRuntime | null) | null = null;

// 绑定运行时工厂（主进程处理器初始化时调用）
export function bindRemoteRuntime(
  factory: ((service: RemoteRuntimeService) => RemoteRuntime | null) | null,
): void {
  bound = factory;
}

// 取（或建）租用运行时；服务没有配置路径时返回 null（测试假服务）
export function getRemoteRuntime(service: RemoteRuntimeService): RemoteRuntime | null {
  if (bound) return bound(service);
  if (typeof service.getConfigFilePath !== 'function') return null;
  if (!singleton) {
    const dir = path.dirname(service.getConfigFilePath());
    const vast = new VastService({ dir: path.join(dir, 'vast'), safeStorage });
    const ssh = new SshRunner({
      directory: vast.rentalDirectory(),
      knownHostsDir: path.join(dir, 'vast'),
    });
    const tunnels = new RemoteTunnelRegistry({ runner: ssh });
    const baseOf = (name: string): string | null => {
      const tunnel = tunnels.find(name);
      return tunnel ? `http://127.0.0.1:${tunnel.localPort}` : null;
    };
    singleton = {
      vast,
      ssh,
      tunnels,
      chat: async (name, body) => {
        const base = baseOf(name);
        if (!base) return { ok: false, error: '该实例的隧道未就绪。' };
        try {
          const res = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...body, model: name }),
          });
          if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
          return { ok: true, value: await res.json() };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
      chatStream: async (name, body, onChunk) => {
        const base = baseOf(name);
        if (!base) return { ok: false, error: '该实例的隧道未就绪。' };
        try {
          const res = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
            body: JSON.stringify({ ...body, model: name, stream: true }),
          });
          if (!res.ok || !res.body) return { ok: false, error: `HTTP ${res.status}` };
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            onChunk(value);
          }
          return { ok: true };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : String(error) };
        }
      },
    };
  }
  return singleton;
}

// 就绪隧道对应的模型 id 列表
export function remoteModelIds(runtime: RemoteRuntime | null): RemoteTunnelInfo[] {
  return runtime ? runtime.tunnels.list().filter((tunnel) => tunnel.status === 'ready') : [];
}

// 重置单例（测试用）
export function resetRemoteRuntime(): void {
  singleton = null;
}
