/**
 * 租卡远程模型自动发现与隧道自动连接：供各文本工作区下拉、本地 API 服务器与视觉理解统一复用。
 */
import { getRemoteRuntime, type RemoteRuntime } from './remoteRuntime';
import type { LocalLlmService } from './LocalLlmService';

// 远端模型展示项
export interface RemoteModelOption {
  // 模型选择 ID（vast/<隧道名>，供 isRemoteModelId 识别）
  id: string;
  // 下拉展示名（含租卡标注）
  label: string;
}

// 隧道名 → 远端实际模型名缓存（避免每次拉下拉都查 /v1/models）
const remoteModelNameCache = new Map<string, string>();
// 实例自动连接尝试冷却记录（60 秒内同一实例不重复尝试开隧道）
const autoConnectCooldown = new Map<number, number>();

// 通过已就绪隧道本地端口查询远端 llama-server 的模型名
async function queryRemoteModelName(localPort: number): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 2500);
  try {
    const res = await fetch(`http://127.0.0.1:${localPort}/v1/models`, { signal: ctrl.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const id = json.data?.[0]?.id;
    return typeof id === 'string' && id.trim() ? id.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 收集当前已 ready 隧道对应的租卡模型下拉项（含远端模型名刷新缓存）
export async function listReadyRemoteModelOptions(runtime: RemoteRuntime): Promise<RemoteModelOption[]> {
  const readyTunnels = runtime.tunnels.list().filter((t) => t.status === 'ready');
  const out: RemoteModelOption[] = [];
  for (const tunnel of readyTunnels) {
    // 优先使用缓存，无缓存时现场拉一次远端模型名
    let modelName = remoteModelNameCache.get(tunnel.name) ?? null;
    if (!modelName) {
      modelName = await queryRemoteModelName(tunnel.localPort);
      if (modelName) remoteModelNameCache.set(tunnel.name, modelName);
    }
    const label = `${modelName || tunnel.name}（租卡实例 #${tunnel.instanceId}）`;
    out.push({ id: `vast/${tunnel.name}`, label });
  }
  return out;
}

// 为单台已运行实例打开就绪 SSH 隧道（隧道名采用与远端默认服务名一致的 srv<instanceId>）
async function connectOneInstance(runtime: RemoteRuntime, instanceId: number): Promise<boolean> {
  const existing = runtime.tunnels.list().find((t) => t.instanceId === instanceId && t.status === 'ready');
  if (existing) return true;
  const info = await runtime.vast.refreshRental(instanceId).catch(() => null);
  if (!info || !info.running) return false;
  const name = `srv${instanceId}`;
  // 若存在已断开（down）的旧隧道记录，先关闭清理再重开（生产登记表对已存在 key 直接复用不自动重开）
  for (const t of runtime.tunnels.list().filter((x) => x.instanceId === instanceId && x.status === 'down')) {
    runtime.tunnels.close(t.key);
  }
  const opening = runtime.tunnels.list().find((t) => t.instanceId === instanceId);
  if (opening) return opening.status === 'ready';
  const tunnel = await runtime.tunnels.open(instanceId, 8080, name).catch(() => null);
  if (tunnel && typeof tunnel.localPort === 'number' && tunnel.status !== 'down') {
    const modelName = await queryRemoteModelName(tunnel.localPort);
    if (modelName) remoteModelNameCache.set(name, modelName);
    return true;
  }
  return false;
}

// 立即尝试为候选（已租 + 已附着）运行中的实例建立隧道连接
export async function connectAttachedInstanceTunnels(service: LocalLlmService): Promise<{ connected: number; attempted: number }> {
  const runtime = getRemoteRuntime(service);
  if (!runtime) return { connected: 0, attempted: 0 };
  const rentals = await runtime.vast.rentals().catch(() => ({ app: [], attached: [] as number[] }));
  const candidateIds = [...new Set([...(rentals.app ?? []), ...(rentals.attached ?? [])])];
  let connected = 0;
  let attempted = 0;
  for (const id of candidateIds) {
    const already = runtime.tunnels.list().some((t) => t.instanceId === id && t.status === 'ready');
    if (already) { connected += 1; continue; }
    attempted += 1;
    if (await connectOneInstance(runtime, id)) connected += 1;
  }
  return { connected, attempted };
}

// 列出可用租卡模型：立即返回已就绪隧道模型；autoConnect 为 true 时后台触发已附着实例自动连隧道
export async function discoverRemoteModels(
  service: LocalLlmService,
  options: { autoConnect?: boolean } = {},
): Promise<RemoteModelOption[]> {
  const runtime = getRemoteRuntime(service);
  if (!runtime) return [];
  if (options.autoConnect) {
    const now = Date.now();
    // 避免短时间内重复触发后台连接
    if (!autoConnectCooldown.get(-1) || now - (autoConnectCooldown.get(-1) ?? 0) > 45_000) {
      autoConnectCooldown.set(-1, now);
      void connectAttachedInstanceTunnels(service).catch(() => undefined);
    }
  }
  return listReadyRemoteModelOptions(runtime);
}
