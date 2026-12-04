/** 桥接协议版本 */
export const DOWNLOAD_BRIDGE_PROTOCOL_VERSION = 1;

/** 支持的浏览器类型 */
export type BridgeBrowser = 'chromium' | 'edge' | 'firefox';

/** 配对失败原因 */
export type BridgeFailureReason =
  | 'bridge-unavailable'
  | 'invalid-code'
  | 'code-expired'
  | 'too-many-attempts'
  | 'origin-rejected'
  | 'extension-rejected'
  | 'denied'
  | 'timeout'
  | 'rate-limited'
  | 'invalid-token'
  | 'token-revoked'
  | 'invalid-url'
  | 'unsupported-protocol'
  | 'private-url'
  | 'engine-unavailable'
  | 'store-error'
  | 'media-protected'
  | 'media-unsupported'
  | 'media-limit'
  | 'media-invalid-request'
  | 'media-network'
  | 'media-parse'
  | 'native-host-unavailable'
  | 'protocol';

/** 可信扩展客户端（对外视图） */
export interface TrustedClientInfo {
  /** 客户端标识 */
  id: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 扩展安装标识 */
  installationId: string;
  /** 已验证扩展来源 */
  origin: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近活跃时间 */
  lastSeenAt: number;
  /** 是否已建立实时连接 */
  connected: boolean;
}

/** 持久化的可信客户端 */
export interface StoredTrustedClient {
  /** 客户端标识 */
  id: string;
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 扩展安装标识 */
  installationId: string;
  /** 已验证扩展来源 */
  origin: string;
  /** 令牌摘要（不落盘明文） */
  tokenHash: string;
  /** 创建时间 */
  createdAt: number;
  /** 最近活跃时间 */
  lastSeenAt: number;
  /** 撤销时间 */
  revokedAt?: number;
}

/** 配对阶段 */
export type PairPhase =
  | 'pending'
  | 'awaiting-confirmation'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'failed';

/** 配对客户端信息 */
export interface PairClientInfo {
  /** 客户端 User-Agent */
  userAgent?: string;
}

/** 配对请求来源信息 */
export interface PairRequestInfo {
  /** 浏览器类型 */
  browser: BridgeBrowser;
  /** 扩展 ID */
  extensionId: string;
  /** 安装标识 */
  installationId: string;
  /** 扩展来源 */
  origin: string;
  /** 客户端信息 */
  client?: PairClientInfo;
  /** 请求时间 */
  requestedAt: number;
}

/** 应用侧创建配对结果 */
export interface PairStartResult {
  /** 配对会话 ID */
  pairId: string;
  /** 原始配对码 */
  code: string;
  /** 展示用配对码 */
  formattedCode: string;
  /** 过期时间 */
  expiresAt: number;
  /** 当前阶段 */
  status: PairPhase;
  /** 剩余尝试次数 */
  attemptsRemaining: number;
}

/** 应用侧配对状态 */
export interface PairStatusResult {
  /** 配对会话 ID */
  pairId: string;
  /** 当前阶段 */
  status: PairPhase;
  /** 配对码（仅等待扩展输入时返回） */
  code?: string;
  /** 展示用配对码 */
  formattedCode?: string;
  /** 过期时间 */
  expiresAt: number;
  /** 剩余尝试次数 */
  attemptsRemaining: number;
  /** 待确认扩展信息 */
  request?: PairRequestInfo;
  /** 已批准客户端 */
  client?: TrustedClientInfo;
  /** 失败原因 */
  reason?: BridgeFailureReason;
}

/** 扩展侧轮询结果 */
export interface PairPollResult {
  /** 配对会话 ID */
  pairId: string;
  /** 当前阶段 */
  status: PairPhase;
  /** 过期时间 */
  expiresAt: number;
  /** 失败原因 */
  reason?: BridgeFailureReason;
  /** 一次性下发的令牌 */
  token?: string;
  /** 客户端标识 */
  clientId?: string;
}

/** 媒体流类型 */
export type MediaStreamKind = 'hls' | 'dash';

/** 媒体清单类型 */
export type MediaPlaylistType = 'master' | 'media' | 'unknown';

/** 媒体流提交信息 */
export interface DownloadMediaInfo {
  /** 媒体流类型 */
  kind: MediaStreamKind;
  /** 清单类型 */
  playlistType?: MediaPlaylistType;
  /** 主清单地址 */
  masterUrl?: string;
  /** 可选码率数量 */
  variantCount?: number;
  /** 是否受 DRM 保护 */
  drm?: boolean;
  /** 是否加密 */
  encrypted?: boolean;
  /** 来源页面 */
  sourcePage?: string;
}

/** 扩展提交下载请求 */
export interface DownloadSubmitRequest {
  /** 下载地址 */
  url: string;
  /** 建议文件名 */
  filename?: string;
  /** 来源页面 */
  referrer?: string;
  /** 浏览器标识 */
  userAgent?: string;
  /** Cookie 列表 */
  cookies?: Array<{ name: string; value: string }>;
  /** 仅允许安全头的附加请求头 */
  headers?: Record<string, string>;
  /** 媒体流识别信息 */
  media?: DownloadMediaInfo;
  /** 提交幂等标识 */
  submitId?: string;
}

/** 下载提交结果 */
export interface DownloadSubmitResult {
  /** 下载任务 GID */
  taskId: string;
  /** 是否为重复提交 */
  duplicate: boolean;
  /** 目标文件路径（可用于浏览器等待下载完成） */
  savePath?: string;
  /** 目标文件名 */
  filename?: string;
}

/** 桥接健康状态 */
export interface BridgeHealthInfo {
  /** 是否运行 */
  running: boolean;
  /** 监听端口 */
  port: number | null;
  /** HTTP 地址 */
  address: string | null;
  /** WebSocket 地址 */
  wsUrl: string | null;
  /** 协议版本 */
  protocolVersion: number;
  /** 已配对客户端数 */
  clientCount: number;
  /** 实时连接数 */
  connectedCount: number;
}

/** 客户端列表响应 */
export interface ClientsListResult {
  /** 客户端列表 */
  clients: TrustedClientInfo[];
  /** 桥接状态 */
  bridge: BridgeHealthInfo;
}

/** 健康检查响应 */
export interface HealthCheckResult extends BridgeHealthInfo {
  /** 应用标识 */
  app: 'yuna-download-bridge';
  /** 是否有待确认请求 */
  pairing: PairPhase | 'idle';
  /** 当前令牌是否有效 */
  authenticated?: boolean;
  /** ��ǰ�ͻ��˱�ʶ */
  clientId?: string;
}

/** Bridge task status exposed to browser extensions */
export type BridgeTaskStatus =
  | 'downloading'
  | 'queued'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'removed';

/** Compact task snapshot for the browser extension */
export interface BridgeTaskSummary {
  /** Task identifier (aria2 GID) */
  id: string;
  /** Display name */
  name: string;
  /** Normalized status */
  status: BridgeTaskStatus;
  /** Downloaded bytes */
  bytesDone: number;
  /** Total bytes, zero when unknown */
  bytesTotal: number;
  /** Download speed in bytes per second */
  speedBps: number;
  /** Progress from 0 to 1 */
  progress: number;
  /** Output directory */
  dir: string;
}

/** Task list response */
export interface BridgeTaskListResult {
  /** Task snapshots */
  tasks: BridgeTaskSummary[];
}

/** Task type exposed by the MDXP facade */
export type BridgeTaskType =
  | 'http'
  | 'ftp'
  | 'bt'
  | 'magnet'
  | 'metalink'
  | 'hls'
  | 'dash';

/** Extended task snapshot used by the MDXP facade */
export interface BridgeTaskDetail extends BridgeTaskSummary {
  /** Task type */
  type: BridgeTaskType;
  /** Error message */
  error: string | null;
  /** Error code */
  errorCode: string | null;
  /** Estimated remaining seconds */
  etaSec: number | null;
  /** Creation timestamp */
  createdAt: number;
  /** Finish timestamp */
  finishedAt: number;
  /** Final file path */
  finalPath: string | null;
  /** BitTorrent info hash */
  infoHash: string | null;
}
