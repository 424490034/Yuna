/**
 * 租用 vast.ai 实例上的模型：类型、常量与纯函数。
 */

// 远程模型 id 前缀
export const REMOTE_MODEL_PREFIX = 'vast/';
// 是否远程模型 id
export const isRemoteModelId = (id: string | null | undefined): boolean =>
  !!id && id.startsWith(REMOTE_MODEL_PREFIX);
// 远程模型 slug
export const REMOTE_SLUG = /^[a-z0-9][a-z0-9._-]{0,59}$/;

// 实例所在位置；本机实例缺省
export interface RemoteHost {
  kind: 'vast';
  rentalId: number;
  label: string;
}

export const DEFAULT_ENGINE_TAG = 'b12407';
export const MAX_SESSIONS_PER_HOST = 8;
export const MAX_LANES = 16;
// 应用到停止之间倒计时秒数
export const STOP_COUNTDOWN_SECONDS = 60;

// 远程模型来源
export type RemoteModelSource =
  | { kind: 'local'; modelId: string }
  | { kind: 'hf'; repo: string; bucket: boolean; revision: string; file: string; mmproj: string };

// 从 GGUF 头读到的架构信息
export interface RemoteModelArch {
  architecture: string;
  name?: string;
}

// 远程模型定义
export interface RemoteModelDef {
  id: string;
  name: string;
  source: RemoteModelSource;
  createdAt: number;
  arch?: RemoteModelArch;
}

// 排序方式
export const OFFER_SORTS = ['price', 'value', 'vram', 'reliability', 'down'] as const;
export type OfferSort = (typeof OFFER_SORTS)[number];

// 优惠筛选
export interface OfferFilter {
  minVramGb: number;
  gpuName: string;
  maxGpus: number;
  maxDollarsPerHour: number | null;
  diskGb: number;
  minReliability: number;
  minInetDownMbps: number;
  sort: OfferSort;
}

// 默认筛选
export const DEFAULT_OFFER_FILTER: OfferFilter = {
  minVramGb: 24,
  gpuName: '',
  maxGpus: 1,
  maxDollarsPerHour: 1,
  diskGb: 60,
  minReliability: 0.98,
  minInetDownMbps: 200,
  sort: 'price',
};

// 一个优惠
export interface RemoteOffer {
  id: number;
  machineId: number;
  gpuName: string;
  numGpus: number;
  gpuRamMiB: number;
  cpuCores: number;
  cpuRamMiB: number;
  dollarsPerHour: number;
  dlperf: number | null;
  reliability: number;
  inetDownMbps: number;
  inetUpMbps: number;
  inetDownPerGb: number | null;
  inetUpPerGb: number | null;
  cudaMaxGood: number;
  geolocation: string;
  maxDays: number | null;
  favorite?: boolean;
}

// 搜索结果
export interface OfferSearch {
  offers: RemoteOffer[];
  hidden: RemoteOffer[];
  ignoreError: string | null;
}

// 被忽略的机器
export interface IgnoredMachine {
  machineId: number;
  added: string;
  note: string;
  app: string;
  gpu: string;
  hostId: number | null;
}

// 收藏的机器
export interface FavoriteMachine extends IgnoredMachine {
  dph: number | null;
}

// 机器列表
export interface MachineLists {
  ignored: IgnoredMachine[];
  favorites: FavoriteMachine[];
  error: string | null;
}

// 标记机器请求
export interface MarkMachineRequest {
  machineId: number;
  note: string;
  gpu: string;
  hostId: number | null;
  dph: number | null;
}

// 自动停止设置
export interface AutoStop {
  enabled: boolean;
  idleMinutes: number;
  capHours: number | null;
  apiCountsAsUse: boolean;
}

export const DEFAULT_AUTO_STOP: AutoStop = {
  enabled: true,
  idleMinutes: 30,
  capHours: 12,
  apiCountsAsUse: false,
};
export const ATTACHED_AUTO_STOP: AutoStop = {
  enabled: false,
  idleMinutes: 30,
  capHours: null,
  apiCountsAsUse: false,
};

// vast.ai 实例
export interface VastInstance {
  id: number;
  machineId?: number;
  label: string;
  status: string;
  statusMessage: string;
  gpuName: string;
  numGpus: number;
  gpuRamMiB: number;
  dollarsPerHour: number;
  storageDollarsPerHour: number | null;
  diskGb: number;
  startedAt: number | null;
  image: string;
}

// 租用状态
export type RentalStatus = 'starting' | 'running' | 'stopping' | 'stopped' | 'gone' | 'unknown';
// 安装状态
export type SetupState = 'none' | 'working' | 'ready' | 'failed';

// 远程 GPU
export interface RemoteGpu {
  index: number;
  name: string;
  totalMiB: number;
  usedMiB: number;
  utilization: number;
}

// 远端探测结果（ssh 在租用实例上执行）
export interface RemoteProbe {
  // GPU 列表
  gpus: RemoteGpu[];
  // 家目录剩余 GB
  diskFreeGb: number;
  // 系统描述
  os: string;
  // 是否已有 llama.cpp
  hasLlama: boolean;
}

// 租用上的一个模型
export interface RentalModel {
  modelId: string;
  state: SetupState;
  bytesDone: number;
  bytesTotal: number;
  stage: string;
  error?: string;
}

// 应用使用的实例
export interface Rental extends VastInstance {
  origin: 'app' | 'attached';
  rentalStatus: RentalStatus;
  ssh: { state: 'unknown' | 'connecting' | 'ok' | 'failed'; error?: string };
  engine: { state: SetupState; tag: string; stage: string; error?: string };
  models: RentalModel[];
  gpus: RemoteGpu[];
  diskFreeBytes: number | null;
  foreignProcesses: boolean;
  autoStop: AutoStop;
  watchdog: { state: 'armed' | 'not-armed' | 'unknown'; error?: string };
  inUse: string[];
  lastUsedAt: number | null;
  idleStopAt: number | null;
  capAt: number | null;
  countdown: { at: number; reason: string } | null;
  spent: number;
  error?: string;
}

// 尚未确定结果的租用请求
export interface RentIntent {
  label: string;
  offerId: number;
  dollarsPerHour: number;
  createdAt: number;
  state: 'sending' | 'checking' | 'unresolved';
  message: string;
}

// 远程设置
export interface RemoteSettings {
  engineTag: string;
  image: string;
}

export const DEFAULT_REMOTE_SETTINGS: RemoteSettings = {
  engineTag: '',
  image: 'vastai/base-image:@vastai-automatic-tag',
};

// 远程状态
export interface RemoteState {
  rev: number;
  rentals: Rental[];
  intents: RentIntent[];
  models: RemoteModelDef[];
  settings: RemoteSettings;
  vastKeySource: string;
  hfTokenSource: string;
  credit: number | null;
  ssh: { available: boolean; publicKeyPath: string | null; onAccount: boolean | null; error?: string };
  resolvedEngineTag: string;
  error: string | null;
}

// 租用请求
export interface RentRequest {
  offerId: number;
  shownDollarsPerHour: number;
  filter: OfferFilter;
  autoStop: AutoStop;
  modelId: string;
}

// 批处理目标主机
export type BatchHost = { kind: 'local' } | { kind: 'vast'; rentalId: number } | { kind: 'cloud' };

// 批处理目标
export interface BatchTarget {
  hosts: BatchHost[];
  sessionsPerHost: number;
  contextPerSession: number | null;
  stopRentalsAfter: boolean;
}

export const DEFAULT_BATCH_TARGET: BatchTarget = {
  hosts: [{ kind: 'local' }],
  sessionsPerHost: 1,
  contextPerSession: null,
  stopRentalsAfter: false,
};

// 从磁盘或窗口来的批处理目标：无效项替换为默认、重复主机去掉
export function cleanBatchTarget(raw: unknown): BatchTarget {
  const d = DEFAULT_BATCH_TARGET;
  if (!raw || typeof raw !== 'object') return { ...d, hosts: [...d.hosts] };
  const r = raw as Record<string, unknown>;
  const hosts: BatchHost[] = [];
  for (const h of Array.isArray(r.hosts) ? r.hosts : []) {
    const x = h as { kind?: unknown; rentalId?: unknown } | null;
    if (x?.kind === 'local' && !hosts.some((y) => y.kind === 'local')) {
      hosts.push({ kind: 'local' });
    } else if (x?.kind === 'cloud' && !hosts.some((y) => y.kind === 'cloud')) {
      hosts.push({ kind: 'cloud' });
    } else if (
      x?.kind === 'vast' &&
      Number.isSafeInteger(x.rentalId) &&
      !hosts.some((y) => y.kind === 'vast' && y.rentalId === x.rentalId)
    ) {
      hosts.push({ kind: 'vast', rentalId: x.rentalId as number });
    }
  }
  if (hosts.length === 0) hosts.push({ kind: 'local' });
  const most = Math.max(1, Math.min(MAX_SESSIONS_PER_HOST, Math.floor(MAX_LANES / hosts.length)));
  const n =
    typeof r.sessionsPerHost === 'number' && Number.isFinite(r.sessionsPerHost)
      ? Math.round(r.sessionsPerHost)
      : d.sessionsPerHost;
  const ctx =
    typeof r.contextPerSession === 'number' &&
    Number.isFinite(r.contextPerSession) &&
    r.contextPerSession >= 1024
      ? Math.round(r.contextPerSession)
      : null;
  return {
    hosts: hosts.slice(0, MAX_LANES),
    sessionsPerHost: Math.min(most, Math.max(1, n)),
    contextPerSession: ctx,
    stopRentalsAfter: r.stopRentalsAfter === true,
  };
}

// 计费相关通道
export const BILLING_CHANNELS = ['remote:rent', 'remote:start', 'remote:stop', 'remote:destroy'] as const;

// vast.ai 面板状态
export interface VastStatus {
  // 是否已有可用密钥
  keySaved: boolean;
  // 密钥来源（应用内保存 / 环境变量 / CLI 文件）
  keySource: string | null;
  // 账户余额（美元）；未读取为 null
  credit: number | null;
  error: string | null;
}
