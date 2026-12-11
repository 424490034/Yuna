// info Yuna Browser Relay 纯状态判定：探活结果解析、版本一致性、能力协议、失败分类与退避计算
// info 本文件不依赖 Electron/Bun，便于主进程与 worker 共用并单独测试

/** 扩展发现协议最低版本（低于该版本无法安全驱动标签页） */
export const MIN_RELAY_EXTENSION_PROTOCOL = 1;

/** relay 探活快照 */
export interface RelayProbeSnapshot {
  /** 端点是否有 HTTP 响应 */
  reachable: boolean;
  /** 是否为 relay 服务（200/503） */
  running: boolean;
  /** 扩展是否已连接（200） */
  connected: boolean;
  /** 探活命中的端点地址（http://127.0.0.1:<port>；不可达时无此字段） */
  endpointUrl?: string;
  /** relay 引擎版本 */
  relayVersion?: string;
  /** 已连接扩展版本 */
  extensionVersion?: string;
  /** relay 支持的发现协议版本 */
  relayProtocol?: number;
  /** 已连接扩展支持的发现协议版本（0 表示无兼容扩展） */
  extensionProtocol?: number;
  /** 当前连接到 relay 的 CDP 客户端数（重载扩展前用于判定是否空闲） */
  cdpClients?: number;
}

/** Relay 生命周期状态 */
export type BrowserRelayLifecycleStatus =
  | 'idle'
  | 'ready'
  | 'awaiting-extension'
  | 'version-mismatch'
  | 'port-conflict'
  | 'start-error';

/** Relay 来源 */
export type BrowserRelaySource = 'started' | 'adopted' | 'none';

/** Relay 确保结果（保持 running/connected 兼容既有调用方） */
export interface BrowserRelayEnsureResult {
  /** 中继服务是否可用 */
  running: boolean;
  /** 扩展是否已连接 */
  connected: boolean;
  /** 生命周期状态 */
  status: BrowserRelayLifecycleStatus;
  /** 服务来源：本轮启动 / 接管已有实例 / 未启动 */
  source: BrowserRelaySource;
  /** 是否接管了已有实例 */
  adopted: boolean;
  /** relay 与扩展版本是否不一致 */
  versionMismatch: boolean;
  /** 扩展是否需要更新或重载 */
  extensionNeedsReload: boolean;
  /** 本轮尝试次数 */
  attempts: number;
  /** relay 引擎版本 */
  relayVersion?: string;
  /** 已连接扩展版本 */
  extensionVersion?: string;
  /** 失败原因 */
  error?: string;
}

/** 退避计算参数 */
export interface RelayBackoffOptions {
  /** 首次退避基数（毫秒） */
  baseMs?: number;
  /** 单次退避上限（毫秒） */
  maxMs?: number;
  /** 增长倍数 */
  factor?: number;
  /** 抖动比例（0~1，正负对称） */
  jitterRatio?: number;
  /** 随机源，便于测试注入 */
  random?: () => number;
}

/** 无响应探活快照 */
export const UNREACHABLE_RELAY_PROBE: RelayProbeSnapshot = {
  reachable: false,
  running: false,
  connected: false,
};

/** 读取对象字段（非对象返回空对象） */
function readRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

/** 读取协议版本号（兼容数字与数字字符串） */
function readProtocolNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

/** 归一化版本号：去空白与前置 v */
export function normalizeRelayVersion(value: string | undefined): string {
  return (value ?? '').trim().replace(/^v/i, '');
}

/** 判断 relay 与扩展版本是否不一致（缺失任一侧时视为未知） */
export function isRelayVersionMismatch(
  relayVersion: string | undefined,
  extensionVersion: string | undefined,
): boolean {
  const relay = normalizeRelayVersion(relayVersion);
  const extension = normalizeRelayVersion(extensionVersion);
  return relay.length > 0 && extension.length > 0 && relay !== extension;
}

/** 从 HTTP 状态码与响应体解析 relay 探活快照 */
export function classifyRelayProbeResponse(status: number, body: unknown): RelayProbeSnapshot {
  const record = readRecord(body);
  const relayVersion =
    typeof record.ompRelayVersion === 'string' ? record.ompRelayVersion : undefined;
  const extensionVersion =
    typeof record.ompExtensionVersion === 'string' ? record.ompExtensionVersion : undefined;
  const relayProtocol = readProtocolNumber(record.ompRelayDiscardedTabsProtocol);
  const extensionProtocol = readProtocolNumber(record.ompExtensionDiscardedTabsProtocol);
  const cdpClients = readProtocolNumber(record.ompRelayCdpClients);
  const running = status === 200 || status === 503;
  return {
    reachable: true,
    running,
    connected: status === 200,
    ...(relayVersion ? { relayVersion } : {}),
    ...(extensionVersion ? { extensionVersion } : {}),
    ...(relayProtocol === undefined ? {} : { relayProtocol }),
    ...(extensionProtocol === undefined ? {} : { extensionProtocol }),
    ...(cdpClients === undefined ? {} : { cdpClients }),
  };
}

/** 判断已连接扩展的发现协议是否兼容（relay 未上报时视为未知兼容） */
export function isRelayExtensionProtocolCompatible(snapshot: RelayProbeSnapshot): boolean {
  if (!snapshot.connected || snapshot.extensionProtocol === undefined) {
    return true;
  }
  return snapshot.extensionProtocol >= MIN_RELAY_EXTENSION_PROTOCOL;
}

/** 判断启动异常是否表示端口被占用 */
export function isAddressInUseError(error: unknown): boolean {
  const record = readRecord(error);
  const code = typeof record.code === 'string' ? record.code : '';
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /EADDRINUSE|address already in use|port .* in use/i.test(`${code} ${message}`);
}

/** 计算带抖动的指数退避（含上限） */
export function computeRelayBackoffMs(attempt: number, options: RelayBackoffOptions = {}): number {
  const baseMs = options.baseMs ?? 250;
  const maxMs = options.maxMs ?? 2_000;
  const factor = options.factor ?? 2;
  const jitterRatio = Math.min(Math.max(options.jitterRatio ?? 0.25, 0), 1);
  const random = options.random ?? Math.random;
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const raw = Math.min(maxMs, baseMs * factor ** safeAttempt);
  const jitter = raw * jitterRatio * (random() * 2 - 1);
  return Math.max(0, Math.round(raw + jitter));
}

/** 判断结果是否属于可重试的启动失败 */
export function isRetryableRelayFailure(result: BrowserRelayEnsureResult): boolean {
  return result.status === 'port-conflict' || result.status === 'start-error';
}

/** 构造失败结果 */
export function createBrowserRelayFailureResult(
  status: BrowserRelayLifecycleStatus,
  error: string,
  attempts: number,
): BrowserRelayEnsureResult {
  return {
    running: false,
    connected: false,
    status,
    source: 'none',
    adopted: false,
    versionMismatch: false,
    extensionNeedsReload: false,
    attempts,
    error,
  };
}

/** 根据探活快照构造结果 */
export function createBrowserRelaySnapshotResult(
  snapshot: RelayProbeSnapshot,
  source: BrowserRelaySource,
  attempts: number,
  statusOverride?: BrowserRelayLifecycleStatus,
): BrowserRelayEnsureResult {
  const versionMismatch = isRelayVersionMismatch(
    snapshot.relayVersion,
    snapshot.extensionVersion,
  );
  return {
    running: snapshot.running,
    connected: snapshot.connected,
    status: statusOverride ?? deriveRelayLifecycleStatus(snapshot),
    source,
    adopted: source === 'adopted',
    versionMismatch,
    extensionNeedsReload: versionMismatch,
    attempts,
    ...(snapshot.relayVersion ? { relayVersion: snapshot.relayVersion } : {}),
    ...(snapshot.extensionVersion ? { extensionVersion: snapshot.extensionVersion } : {}),
  };
}

/** 根据探活快照推导生命周期状态 */
export function deriveRelayLifecycleStatus(
  snapshot: RelayProbeSnapshot,
): BrowserRelayLifecycleStatus {
  if (!snapshot.running) {
    return 'start-error';
  }
  if (isRelayVersionMismatch(snapshot.relayVersion, snapshot.extensionVersion)) {
    return 'version-mismatch';
  }
  return snapshot.connected ? 'ready' : 'awaiting-extension';
}
