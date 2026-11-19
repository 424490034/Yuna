import path from 'node:path';
import { existsSync } from 'node:fs';
import type { ServerConfig } from './core/types';
import { parseRemoteExtensionAttestation } from './remoteExtensionAttestationConfig';
import { loadAuthConfig, toPublicAuthConfig, type AuthConfig } from './auth/config';
import { resolveHistoryDbPath } from './history/historyStore';
import { loadNoticePolicy } from './notice/policy';
import {
  DEFAULT_LOG_MAX_BYTES,
  DEFAULT_LOG_MAX_FILES,
} from './logger';
import { loadNasServerConfig } from './platform/nas/config';
import type { NasServerConfig } from './platform/nas/types';
import {
  DEFAULT_SECURITY_CONFIG,
  type RateLimitRuleConfig,
  type SecurityConfig,
} from './middleware/security';

/** 默认监听地址，仅允许本机访问 */
const DEFAULT_HOST = '127.0.0.1';
/** 默认监听端口 */
const DEFAULT_PORT = 17800;
/** 默认 aria2 RPC 地址 */
const DEFAULT_RPC_URL = 'http://127.0.0.1:6800/jsonrpc';
/** 默认 aria2 请求超时 */
const DEFAULT_TIMEOUT_MS = 5000;
/** 默认单次添加任务上限 */
const DEFAULT_MAX_TASKS_PER_ADD = 50;
/** 默认单次查询上限 */
const DEFAULT_MAX_TASK_QUERY = 200;
/** 默认原始种子上传上限 32 MiB */
export const DEFAULT_MAX_TORRENT_UPLOAD_BYTES = 32 * 1024 * 1024;
/** 原始种子上传下限 1 MiB */
export const MIN_TORRENT_UPLOAD_BYTES = 1 * 1024 * 1024;
/** 原始种子上传上限 256 MiB */
export const MAX_TORRENT_UPLOAD_BYTES = 256 * 1024 * 1024;
/** 默认可下载协议 */
const DEFAULT_SCHEMES = ['http', 'https', 'ftp', 'magnet'];
/** 默认数据目录 */
const DEFAULT_DATA_DIR = 'data';
/** 默认设置文件名 */
const DEFAULT_SETTINGS_FILE = 'server-settings.json';
/** 默认历史文件名 */
const DEFAULT_HISTORY_FILE = 'server-history.json';
/** 默认终态 journal 文件名 */
const DEFAULT_TERMINAL_JOURNAL_FILE = 'terminal-finalize-journal.jsonl';
/** 默认历史最大保留条数 */
const DEFAULT_MAX_HISTORY = 1000;
/** 默认历史采集间隔 */
const DEFAULT_HISTORY_POLL_MS = 10000;
/** 默认 GeoIP 数据库文件 */
const DEFAULT_GEOIP_DB_FILE = 'geoip-database.txt';
/** 默认 NAT 诊断状态文件 */
const DEFAULT_NAT_DIAGNOSTICS_FILE = 'nat-diagnostics.json';
/** 默认限速重算间隔 */
const DEFAULT_SPEED_LIMIT_TICK_MS = 30000;
/** 默认启用残留清理 */
export const DEFAULT_CLEANUP_ENABLED = true;
/** 默认残留保留天数 */
export const DEFAULT_CLEANUP_RETENTION_DAYS = 7;
/** 默认残留清理间隔：6 小时 */
export const DEFAULT_CLEANUP_INTERVAL_MS = 6 * 60 * 60 * 1000;
/** 残留清理间隔下限 */
const MIN_CLEANUP_INTERVAL_MS = 60 * 1000;
/** 默认关闭远程扩展桥 */
const DEFAULT_REMOTE_EXTENSION_ENABLED = false;
/** 默认桥接数据子目录名 */
const DEFAULT_BRIDGE_DATA_DIR = 'bridge';
/** Chromium 扩展标识：32 位 a-p */
const CHROMIUM_EXTENSION_ID_PATTERN = /^[a-p]{32}$/;
/** Firefox 扩展标识：标准 8-4-4-4-12 十六进制 UUID */
const FIREFOX_EXTENSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Headless 服务完整配置 */
export interface HeadlessServerConfig extends ServerConfig {
  /** 认证配置 */
  auth: AuthConfig;
  /** NAS 平台配置 */
  nas: NasServerConfig;
  /** 公开部署安全配置 */
  security: SecurityConfig;
}

/** 配置加载选项 */
export interface LoadConfigOptions {
  /** 环境变量集合 */
  env?: NodeJS.ProcessEnv;
  /** 工作目录，用于解析相对路径 */
  cwd?: string;
}

/**
 * 判断地址是否为本机回环地址
 * @param host 监听地址
 * @returns 是否为回环地址
 */
export const isLoopbackHost = (host: string): boolean => {
  const normalized = host.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (normalized === 'localhost' || normalized === '::1') {
    return true;
  }
  if (normalized === '0.0.0.0' || normalized === '::') {
    return false;
  }
  return /^127\./.test(normalized);
};

/**
 * 解析端口号
 * @param raw 原始环境变量
 * @returns 合法端口
 */
const parsePort = (raw: string | undefined): number => {
  if (!raw || !raw.trim()) {
    return DEFAULT_PORT;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`YUNA_SERVER_PORT 非法：${raw}`);
  }
  return port;
};

/**
 * 解析正整数
 * @param raw 原始环境变量
 * @param fallback 默认值
 * @param name 变量名
 * @returns 正整数
 */
const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  name: string,
): number => {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} 非法：${raw}`);
  }
  return value;
};

/**
 * 解析字节上限并收敛到合法区间
 * @param raw 原始环境变量
 * @param fallback 默认值
 * @param min 最小值
 * @param max 最大值
 * @returns 字节上限
 */
const parseByteLimit = (
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number => {
  if (!raw || !raw.trim()) {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
};

/**
 * 解析逗号分隔列表
 * @param raw 原始环境变量
 * @returns 去空后的列表
 */
const parseList = (raw: string | undefined): string[] => {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
};

/**
 * 归一化扩展来源，非法时返回 null
 * 仅接受无路径、查询、片段与用户信息的扩展 origin
 * @param value 原始来源
 * @returns 小写归一化 origin 或 null
 */
export const normalizeExtensionOrigin = (value: string): string | null => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.port !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    (parsed.pathname !== '' && parsed.pathname !== '/')
  ) {
    return null;
  }
  if (parsed.protocol === 'chrome-extension:') {
    // Chromium 扩展标识区分大小写，仅接受小写 a-p
    const id = parsed.hostname;
    return CHROMIUM_EXTENSION_ID_PATTERN.test(id)
      ? `chrome-extension://${id}`
      : null;
  }
  if (parsed.protocol === 'moz-extension:') {
    const id = parsed.hostname.toLowerCase();
    return FIREFOX_EXTENSION_ID_PATTERN.test(id)
      ? `moz-extension://${id}`
      : null;
  }
  return null;
};

/**
 * 解析远程扩展准入来源白名单
 * @param raw 原始环境变量
 * @returns 去重后的合法 origin 列表
 */
const parseRemoteExtensionAllowedOrigins = (
  raw: string | undefined,
): string[] => {
  const origins = parseList(raw).map((entry) => {
    const origin = normalizeExtensionOrigin(entry);
    if (origin === null) {
      throw new Error(
        `YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS 非法：${entry}`,
      );
    }
    return origin;
  });
  return Array.from(new Set(origins));
};

/**
 * 校验 aria2 RPC 地址
 * @param raw 原始地址
 * @returns 合法地址
 */
const parseRpcUrl = (raw: string | undefined): string => {
  const value = (raw || DEFAULT_RPC_URL).trim();
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`YUNA_ARIA2_RPC_URL 非法：${value}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`YUNA_ARIA2_RPC_URL 仅支持 http/https：${value}`);
  }
  return parsed.toString();
};

/**
 * 解析 Web UI 静态目录
 * @param env 环境变量
 * @param cwd 工作目录
 * @returns 静态目录绝对路径
 */
/**
 * 解析可选文件路径
 * @param raw 原始环境变量
 * @param cwd 工作目录
 * @returns 绝对路径或空字符串
 */
const resolveOptionalPath = (raw: string | undefined, cwd: string): string => {
  const value = (raw || '').trim();
  return value ? path.resolve(cwd, value) : '';
};

/**
 * 解析可信代理配置
 * 默认关闭；仅允许显式 loopback、true 或逗号分隔地址
 * @param raw 原始环境变量
 * @returns Express trust proxy 值
 */
/**
 * 解析任务文件删除模式
 * 配置回收站目录时默认使用回收站，否则保持永久删除
 * @param raw 原始配置
 * @param hasTrashDir 是否配置回收站目录
 * @returns 删除模式
 */
const parseDeleteMode = (
  raw: string | undefined,
  hasTrashDir: boolean,
): 'permanent' | 'trash' => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    return hasTrashDir ? 'trash' : 'permanent';
  }
  if (value === 'permanent' || value === 'trash') {
    return value;
  }
  throw new Error(`YUNA_DELETE_MODE 非法：${raw}`);
};

const parseTrustProxy = (
  raw: string | undefined,
): boolean | string | string[] => {
  const value = (raw || '').trim();
  if (!value || value === 'false' || value === '0') {
    return false;
  }
  if (value === 'true') {
    return true;
  }
  if (value === 'loopback') {
    return 'loopback';
  }
  const entries = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (entries.length === 0) {
    throw new Error(`YUNA_TRUST_PROXY 非法：${value}`);
  }
  return entries;
};

/**
 * 解析布尔环境变量
 * @param raw 原始值
 * @param name 变量名
 * @param fallback 默认值
 * @returns 布尔值
 */
const parseBooleanFlag = (
  raw: string | undefined,
  name: string,
  fallback: boolean,
): boolean => {
  const value = (raw || '').trim().toLowerCase();
  if (!value) {
    return fallback;
  }
  if (['1', 'true', 'yes', 'on'].includes(value)) {
    return true;
  }
  if (['0', 'false', 'no', 'off'].includes(value)) {
    return false;
  }
  throw new Error(`${name} 非法：${raw}`);
};

/**
 * 解析单个限流规则
 * @param env 环境变量
 * @param scope 作用域
 * @param fallback 默认规则
 * @returns 限流规则
 */
const parseRateLimitRule = (
  env: NodeJS.ProcessEnv,
  scope: 'LOGIN' | 'PAIRING' | 'MDXP',
  fallback: RateLimitRuleConfig,
): RateLimitRuleConfig => ({
  windowMs: parsePositiveInt(
    env[`YUNA_SECURITY_${scope}_WINDOW_MS`],
    fallback.windowMs,
    `YUNA_SECURITY_${scope}_WINDOW_MS`,
  ),
  max: parsePositiveInt(
    env[`YUNA_SECURITY_${scope}_MAX`],
    fallback.max,
    `YUNA_SECURITY_${scope}_MAX`,
  ),
  lockMs: parsePositiveInt(
    env[`YUNA_SECURITY_${scope}_LOCK_MS`],
    fallback.lockMs,
    `YUNA_SECURITY_${scope}_LOCK_MS`,
  ),
  maxFailures: parsePositiveInt(
    env[`YUNA_SECURITY_${scope}_MAX_FAILURES`],
    fallback.maxFailures,
    `YUNA_SECURITY_${scope}_MAX_FAILURES`,
  ),
});

/**
 * 加载公开部署安全配置
 * @param env 环境变量
 * @returns 安全配置
 */
const loadSecurityConfig = (env: NodeJS.ProcessEnv): SecurityConfig => ({
  rateLimit: {
    enabled: parseBooleanFlag(
      env.YUNA_SECURITY_RATE_LIMIT_ENABLED,
      'YUNA_SECURITY_RATE_LIMIT_ENABLED',
      DEFAULT_SECURITY_CONFIG.rateLimit.enabled,
    ),
    login: parseRateLimitRule(
      env,
      'LOGIN',
      DEFAULT_SECURITY_CONFIG.rateLimit.login,
    ),
    pairing: parseRateLimitRule(
      env,
      'PAIRING',
      DEFAULT_SECURITY_CONFIG.rateLimit.pairing,
    ),
    mdxp: parseRateLimitRule(
      env,
      'MDXP',
      DEFAULT_SECURITY_CONFIG.rateLimit.mdxp,
    ),
  },
  csrf: {
    enabled: parseBooleanFlag(
      env.YUNA_SECURITY_CSRF_ENABLED,
      'YUNA_SECURITY_CSRF_ENABLED',
      DEFAULT_SECURITY_CONFIG.csrf.enabled,
    ),
  },
  publicBinding: {
    allowInsecure: parseBooleanFlag(
      env.YUNA_ALLOW_INSECURE_PUBLIC,
      'YUNA_ALLOW_INSECURE_PUBLIC',
      DEFAULT_SECURITY_CONFIG.publicBinding.allowInsecure,
    ),
  },
});

/**
 * 校验并归一化远程扩展公开地址
 * @param raw 原始地址
 * @param enabled 是否启用
 * @returns 归一化地址，未配置时为空串
 */
const parseRemoteExtensionPublicUrl = (
  raw: string | undefined,
  enabled: boolean,
): string => {
  const value = (raw || '').trim();
  if (!value) {
    if (enabled) {
      throw new Error(
        '启用远程扩展必须设置 YUNA_REMOTE_EXTENSION_PUBLIC_URL',
      );
    }
    return '';
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`YUNA_REMOTE_EXTENSION_PUBLIC_URL 非法：${value}`);
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new Error(
      `YUNA_REMOTE_EXTENSION_PUBLIC_URL 仅支持 ws/wss：${value}`,
    );
  }
  if (
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== '' ||
    parsed.host === ''
  ) {
    throw new Error(`YUNA_REMOTE_EXTENSION_PUBLIC_URL 非法：${value}`);
  }
  const basePath =
    parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
  return `${parsed.protocol}//${parsed.host}${basePath}`;
};

const resolveWebDir = (env: NodeJS.ProcessEnv, cwd: string): string => {
  const configured = env.YUNA_WEB_DIR?.trim();
  if (configured) {
    return path.resolve(cwd, configured);
  }
  const candidates = [
    path.resolve(cwd, 'src/server/web'),
    path.resolve(__dirname, 'web'),
    path.resolve(__dirname, '../src/server/web'),
  ];
  return candidates.find((candidate) => existsSync(candidate)) || candidates[0];
};

/**
 * 从环境变量加载服务端配置
 * @param options 加载选项
 * @returns 归一化后的服务配置
 */
export const loadServerConfig = (
  options: LoadConfigOptions = {},
): HeadlessServerConfig => {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const host = (env.YUNA_SERVER_HOST || DEFAULT_HOST).trim();
  if (!host) {
    throw new Error('YUNA_SERVER_HOST 不能为空');
  }

  let bindLoopback = isLoopbackHost(host);
  const authToken = (env.YUNA_AUTH_TOKEN || '').trim();
  const operatorTokenFile = path.resolve(
    cwd,
    (env.YUNA_OPERATOR_TOKEN_FILE || '').trim() ||
      path.join(env.YUNA_DATA_DIR || DEFAULT_DATA_DIR, 'operator-token'),
  );
  const deviceTokensFile = path.resolve(
    cwd,
    (env.YUNA_DEVICE_TOKENS_FILE || '').trim() ||
      path.join(env.YUNA_DATA_DIR || DEFAULT_DATA_DIR, 'device-tokens.json'),
  );
  const tlsCertFile = resolveOptionalPath(env.YUNA_TLS_CERT_FILE, cwd);
  const tlsKeyFile = resolveOptionalPath(env.YUNA_TLS_KEY_FILE, cwd);
  const trustProxy = parseTrustProxy(env.YUNA_TRUST_PROXY);

  let downloadDir = path.resolve(
    cwd,
    (env.YUNA_DOWNLOAD_DIR || 'downloads').trim(),
  );
  const configuredDirs = parseList(env.YUNA_ALLOWED_DIRS).map((dir) =>
    path.resolve(cwd, dir),
  );
  let allowedDirs =
    configuredDirs.length > 0 ? configuredDirs : [downloadDir];
  const trashDir = resolveOptionalPath(env.YUNA_TRASH_DIR, cwd);
  const deleteMode = parseDeleteMode(env.YUNA_DELETE_MODE, Boolean(trashDir));
  if (deleteMode === 'trash' && !trashDir) {
    throw new Error('YUNA_DELETE_MODE=trash 时必须配置 YUNA_TRASH_DIR');
  }
  const schemes = parseList(env.YUNA_ALLOW_URL_SCHEMES).map((scheme) =>
    scheme.toLowerCase(),
  );
  const dataDir = path.resolve(
    cwd,
    (env.YUNA_DATA_DIR || DEFAULT_DATA_DIR).trim() || DEFAULT_DATA_DIR,
  );
  const nas = loadNasServerConfig({ env, cwd, dataDir });
  if (nas.mode !== 'operator') {
    if (tlsCertFile || tlsKeyFile) {
      throw new Error('NAS 模式由平台网关终止 TLS，不支持内置 TLS 文件');
    }
    bindLoopback = false;
    if (nas.roots.length > 0) {
      downloadDir = nas.roots[0];
      allowedDirs = [...nas.roots];
    }
  }
  const settingsFileRaw = (env.YUNA_SETTINGS_FILE || '').trim();
  const settingsFile = settingsFileRaw
    ? path.resolve(cwd, settingsFileRaw)
    : path.join(dataDir, DEFAULT_SETTINGS_FILE);
  const historyFileRaw = (env.YUNA_HISTORY_FILE || '').trim();
  const historyFile = historyFileRaw
    ? path.resolve(cwd, historyFileRaw)
    : path.join(dataDir, DEFAULT_HISTORY_FILE);
  const terminalJournalFile =
    resolveOptionalPath(env.YUNA_TERMINAL_JOURNAL_FILE, cwd) ||
    path.join(dataDir, DEFAULT_TERMINAL_JOURNAL_FILE);
  const remoteExtensionEnabled = parseBooleanFlag(
    env.YUNA_REMOTE_EXTENSION_ENABLED,
    'YUNA_REMOTE_EXTENSION_ENABLED',
    DEFAULT_REMOTE_EXTENSION_ENABLED,
  );
  const remoteExtensionPublicUrl = parseRemoteExtensionPublicUrl(
    env.YUNA_REMOTE_EXTENSION_PUBLIC_URL,
    remoteExtensionEnabled,
  );
  const remoteExtensionAllowedOrigins = parseRemoteExtensionAllowedOrigins(
    env.YUNA_REMOTE_EXTENSION_ALLOWED_ORIGINS,
  );
  const remoteExtensionAttestation = parseRemoteExtensionAttestation(env);
  const bridgeDataDir = path.resolve(
    cwd,
    (env.YUNA_BRIDGE_DATA_DIR || '').trim() ||
      path.join(dataDir, DEFAULT_BRIDGE_DATA_DIR),
  );
  const geoipDbFile = resolveOptionalPath(env.YUNA_GEOIP_DB_FILE, cwd) ||
    path.join(dataDir, DEFAULT_GEOIP_DB_FILE);
  const natDiagnosticsFile =
    resolveOptionalPath(env.YUNA_NAT_DIAGNOSTICS_FILE, cwd) ||
    path.join(dataDir, DEFAULT_NAT_DIAGNOSTICS_FILE);
  const speedLimitTickMs = parsePositiveInt(
    env.YUNA_SPEED_LIMIT_TICK_MS,
    DEFAULT_SPEED_LIMIT_TICK_MS,
    'YUNA_SPEED_LIMIT_TICK_MS',
  );
  const logFile = resolveOptionalPath(env.YUNA_LOG_FILE, cwd);
  const logMaxBytes = parseByteLimit(
    env.YUNA_LOG_MAX_BYTES,
    DEFAULT_LOG_MAX_BYTES,
    1024,
    1024 * 1024 * 1024,
  );
  const logMaxFiles = Math.min(
    100,
    parsePositiveInt(
      env.YUNA_LOG_MAX_FILES,
      DEFAULT_LOG_MAX_FILES,
      'YUNA_LOG_MAX_FILES',
    ),
  );
  const cleanupEnabled = parseBooleanFlag(
    env.YUNA_CLEANUP_ENABLED,
    'YUNA_CLEANUP_ENABLED',
    DEFAULT_CLEANUP_ENABLED,
  );
  const cleanupRetentionDays = parsePositiveInt(
    env.YUNA_CLEANUP_RETENTION_DAYS,
    DEFAULT_CLEANUP_RETENTION_DAYS,
    'YUNA_CLEANUP_RETENTION_DAYS',
  );
  const cleanupIntervalMs = Math.max(
    MIN_CLEANUP_INTERVAL_MS,
    parsePositiveInt(
      env.YUNA_CLEANUP_INTERVAL_MS,
      DEFAULT_CLEANUP_INTERVAL_MS,
      'YUNA_CLEANUP_INTERVAL_MS',
    ),
  );

  return {
    host,
    port: parsePort(env.YUNA_SERVER_PORT),
    authToken,
    operatorTokenFile,
    deviceTokensFile,
    tlsCertFile,
    tlsKeyFile,
    trustProxy,
    bindLoopback,
    downloadDir,
    allowedDirs,
    deleteMode,
    trashDir,
    aria2RpcUrl: parseRpcUrl(env.YUNA_ARIA2_RPC_URL),
    aria2Secret: (env.YUNA_ARIA2_SECRET || '').trim(),
    aria2TimeoutMs: parsePositiveInt(
      env.YUNA_ARIA2_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
      'YUNA_ARIA2_TIMEOUT_MS',
    ),
    allowedSchemes:
      schemes.length > 0 ? Array.from(new Set(schemes)) : DEFAULT_SCHEMES,
    maxTasksPerAdd: parsePositiveInt(
      env.YUNA_MAX_TASKS_PER_ADD,
      DEFAULT_MAX_TASKS_PER_ADD,
      'YUNA_MAX_TASKS_PER_ADD',
    ),
    maxTaskQuery: parsePositiveInt(
      env.YUNA_MAX_TASK_QUERY,
      DEFAULT_MAX_TASK_QUERY,
      'YUNA_MAX_TASK_QUERY',
    ),
    maxTorrentUploadBytes: parseByteLimit(
      env.YUNA_MAX_TORRENT_UPLOAD_BYTES,
      DEFAULT_MAX_TORRENT_UPLOAD_BYTES,
      MIN_TORRENT_UPLOAD_BYTES,
      MAX_TORRENT_UPLOAD_BYTES,
    ),
    dataDir,
    settingsFile,
    historyFile,
    terminalJournalFile,
    maxHistory: parsePositiveInt(
      env.YUNA_MAX_HISTORY,
      DEFAULT_MAX_HISTORY,
      'YUNA_MAX_HISTORY',
    ),
    geoipDbFile,
    natDiagnosticsFile,
    speedLimitTickMs,
    logFile,
    logMaxBytes,
    logMaxFiles,
    remoteExtensionEnabled,
    remoteExtensionPublicUrl,
    remoteExtensionAllowedOrigins,
    remoteExtensionAttestation,
    bridgeDataDir,
    cleanupEnabled,
    cleanupRetentionDays,
    cleanupIntervalMs,
    historyPollMs: parsePositiveInt(
      env.YUNA_HISTORY_POLL_MS,
      DEFAULT_HISTORY_POLL_MS,
      'YUNA_HISTORY_POLL_MS',
    ),
    webDir: resolveWebDir(env, cwd),
    auth: loadAuthConfig(
      env,
      cwd,
      dataDir,
      Boolean(tlsCertFile && tlsKeyFile),
    ),
    nas,
    security: loadSecurityConfig(env),
  };
};

/**
 * 脱敏 RPC 地址中的用户信息
 * @param raw 原始地址
 * @returns 可公开地址
 */
const redactRpcUrl = (raw: string): string => {
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      parsed.username = '***';
      parsed.password = '***';
    }
    return parsed.toString();
  } catch {
    return raw;
  }
};

/**
 * 生成可公开的配置快照
 * @param config 服务配置
 * @returns 不含密钥的配置
 */
export const toPublicConfig = (config: ServerConfig): Record<string, unknown> => {
  return {
    server: {
      host: config.host,
      port: config.port,
      bindLoopback: config.bindLoopback,
      authRequired: config.authToken.length > 0,
      tlsEnabled: Boolean(config.tlsCertFile && config.tlsKeyFile),
      trustProxy: config.trustProxy,
    },
    download: {
      defaultDir: config.downloadDir,
      allowedDirs: config.allowedDirs,
      deleteMode: config.deleteMode,
      trashDir: config.trashDir || null,
    },
    aria2: {
      rpcUrl: redactRpcUrl(config.aria2RpcUrl),
      secretConfigured: config.aria2Secret.length > 0,
      timeoutMs: config.aria2TimeoutMs,
    },
    limits: {
      maxTasksPerAdd: config.maxTasksPerAdd,
      maxTaskQuery: config.maxTaskQuery,
      maxTorrentUploadBytes: config.maxTorrentUploadBytes,
      allowedSchemes: config.allowedSchemes,
    },
    remoteExtension: {
      enabled: config.remoteExtensionEnabled,
      publicUrl: config.remoteExtensionPublicUrl || null,
      allowedOrigins: config.remoteExtensionAllowedOrigins ?? [],
      attestation: {
        enabled: Boolean(config.remoteExtensionAttestation),
        required: Boolean(config.remoteExtensionAttestation),
        algorithms: config.remoteExtensionAttestation
          ? [
              ...(config.remoteExtensionAttestation.publicKeys.length > 0
                ? ['ed25519']
                : []),
              ...(config.remoteExtensionAttestation.sharedSecrets.length > 0
                ? ['hmac-sha256']
                : []),
            ]
          : [],
        trustedKeys: config.remoteExtensionAttestation
          ? config.remoteExtensionAttestation.publicKeys.length +
            config.remoteExtensionAttestation.sharedSecrets.length
          : 0,
      },
    },
    history: {
      file: config.historyFile,
      dbFile: resolveHistoryDbPath(config.historyFile),
      maxRecords: config.maxHistory,
      pollMs: config.historyPollMs,
    },
    logging: {
      fileEnabled: Boolean(config.logFile),
      file: config.logFile || null,
      maxBytes: config.logMaxBytes ?? DEFAULT_LOG_MAX_BYTES,
      maxFiles: config.logMaxFiles ?? DEFAULT_LOG_MAX_FILES,
    },
    cleanup: {
      enabled: config.cleanupEnabled ?? DEFAULT_CLEANUP_ENABLED,
      retentionDays:
        config.cleanupRetentionDays ?? DEFAULT_CLEANUP_RETENTION_DAYS,
      intervalMs: config.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS,
    },
    notifications: loadNoticePolicy(),
    auth: toPublicAuthConfig(
      (config as HeadlessServerConfig).auth ?? loadAuthConfig({}, process.cwd(), config.dataDir, false),
    ),
    nas: {
      mode: (config as HeadlessServerConfig).nas?.mode ?? 'operator',
      platform: (config as HeadlessServerConfig).nas?.platform ?? null,
    },
    security: {
      rateLimitEnabled:
        (config as HeadlessServerConfig).security?.rateLimit.enabled ??
        DEFAULT_SECURITY_CONFIG.rateLimit.enabled,
      csrfEnabled:
        (config as HeadlessServerConfig).security?.csrf.enabled ??
        DEFAULT_SECURITY_CONFIG.csrf.enabled,
      publicBindingAllowInsecure:
        (config as HeadlessServerConfig).security?.publicBinding.allowInsecure ??
        DEFAULT_SECURITY_CONFIG.publicBinding.allowInsecure,
    },
  };
};
