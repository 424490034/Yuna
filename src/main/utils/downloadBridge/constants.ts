/** 本地桥固定候选端口 */
export const DOWNLOAD_BRIDGE_PORTS = [17832, 17833, 17834, 17835, 17836] as const;

/** 本地桥监听地址 */
export const DOWNLOAD_BRIDGE_HOST = '127.0.0.1';

/** WebSocket 子协议 */
export const DOWNLOAD_BRIDGE_WS_PROTOCOL = 'yuna-download-bridge.v1';

/** 配对码有效时长 */
export const PAIRING_TTL_MS = 120_000;

/** 批准后等待扩展领取令牌的时长 */
export const PAIRING_DELIVERY_TTL_MS = 60_000;

/** 配对码最大错误次数 */
export const PAIRING_MAX_ATTEMPTS = 5;

/** 配对码长度 */
export const PAIRING_CODE_LENGTH = 8;

/** 请求体最大字节数 */
export const BRIDGE_BODY_LIMIT = '256kb';

/** WebSocket 鉴权超时 */
export const WS_AUTH_TIMEOUT_MS = 10_000;

/** WebSocket 心跳间隔 */
export const WS_HEARTBEAT_MS = 30_000;

/** 下载提交幂等缓存时长 */
export const SUBMIT_IDEMPOTENCY_TTL_MS = 10 * 60_000;

/** 允许下载的协议 */
export const ALLOWED_DOWNLOAD_SCHEMES = ['http:', 'https:', 'ftp:', 'magnet:'] as const;

/** 可信客户端存储文件名 */
export const CLIENTS_STORE_FILENAME = 'clients.json';

/** 存储目录名 */
export const BRIDGE_DIRECTORY_NAME = 'download-bridge';

/** 令牌请求头 */
export const TOKEN_HEADER = 'authorization';

/** 允许的请求体字段上限 */
export const LIMITS = {
  /** URL 最大长度 */
  url: 8192,
  /** 文件名最大长度 */
  filename: 180,
  /** Referer 最大长度 */
  referer: 2048,
  /** User-Agent 最大长度 */
  userAgent: 512,
  /** Cookie 数量上限 */
  cookieCount: 100,
  /** Cookie 头最大长度 */
  cookieHeader: 16 * 1024,
  /** 安装标识最大长度 */
  installationId: 128,
  /** 扩展 ID 最大长度 */
  extensionId: 128,
} as const;
