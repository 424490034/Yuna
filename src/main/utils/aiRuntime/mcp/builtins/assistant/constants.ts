// info Assistant MCP Server - 常量与类型定义
// info 提供平台诊断能力:应用信息、日志、错误、源代码、配置查询

// info diagnose action 枚举
export const DIAGNOSE_ACTIONS = [
  'info',
  'providers',
  'health',
  'logs',
  'errors',
  'mcp_status',
  'read_source',
  'config',
  'check_update',
] as const;

// info diagnose action 类型
export type DiagnoseAction = (typeof DIAGNOSE_ACTIONS)[number];

// info 允许的导航路由前缀(防止任意跳转)
// info 仅允许应用内部页面,禁止 /admin、/debug 等敏感路径
export const ALLOWED_NAVIGATION_ROUTES = [
  '/ai',
  '/ai/chat',
  '/ai/agents',
  '/ai/knowledge',
  '/ai/skills',
  '/ai/mcp',
  '/ai/history',
  '/settings',
  '/settings/general',
  '/settings/ai',
  '/settings/about',
  '/desktop',
  '/wallpaper',
  '/notepad',
  '/files',
  '/notes',
] as const;

// info 单次读取日志默认行数
export const DEFAULT_LOG_LINES = 50;

// info 单次读取日志最大行数(防 token 爆炸)
export const MAX_LOG_LINES = 500;

// info 单次读取错误日志最大条数
export const MAX_ERROR_ENTRIES = 200;

// info 扫描错误日志时检查的最近文件数
export const ERROR_SCAN_FILE_COUNT = 3;

// info read_source 单文件最大字节数(200KB)
export const MAX_SOURCE_FILE_BYTES = 200 * 1024;

// info read_source 单文件最大读取行数(用户指定 lines 时)
export const MAX_SOURCE_FILE_LINES = 1000;

// info 查询更新默认超时(ms)
export const CHECK_UPDATE_TIMEOUT_MS = 5000;

// info 健康检查默认超时(ms)
export const HEALTH_CHECK_TIMEOUT_MS = 10_000;

// info 健康检查缓存 TTL(ms)
export const HEALTH_CACHE_TTL_MS = 30_000;

// info 运行时服务接口(由外部注入,避免直接耦合 Electron)
export interface IRuntimeServices {
  // info 获取应用基本信息
  getAppInfo(): AppInfo;
  // info 获取日志目录路径
  getLogDir(): string;
  // info 获取应用根路径(用于 read_source)
  getAppRoot(): string;
  // info 读取用户配置(已脱敏)
  getUserConfig(): Record<string, unknown>;
  // info 列出所有 AI 提供商
  listProviders(): ProviderSummary[];
  // info 检查提供商健康状态(返回连通性结果)
  checkProviderHealth(providerId: string): Promise<HealthCheckResult>;
  // info 获取 MCP Server 状态
  getMcpStatus(): McpStatusSummary[];
  // info 检查更新(返回最新版本信息)
  checkUpdate(): Promise<UpdateCheckResult>;
}

// info AI 提供商摘要
export interface ProviderSummary {
  // info 提供商 ID
  id: string;
  // info 提供商名称
  name: string;
  // info 认证类型
  authType: string;
  // info 端点配置键列表
  endpoints: string[];
  // info 默认聊天端点
  defaultChatEndpoint: string | null;
  // info 是否已配置 API Key
  hasApiKey: boolean;
  // info 是否启用
  enabled: boolean;
}

// info 健康检查结果
export interface HealthCheckResult {
  // info 提供商 ID
  providerId: string;
  // info 状态(reachable/reachable_auth/unreachable/error)
  status: 'reachable' | 'reachable_auth' | 'unreachable' | 'error';
  // info HTTP 状态码(如有)
  httpStatus?: number;
  // info 延迟(ms)
  latencyMs: number;
  // info 主机(已脱敏)
  host: string;
  // info 错误信息(如有)
  error?: string;
}

// info MCP Server 状态摘要
export interface McpStatusSummary {
  // info Server ID
  id: string;
  // info Server 名称
  name: string;
  // info 传输类型
  type: string;
  // info 是否激活
  isActive: boolean;
  // info 命令(stdio 类型)
  command?: string;
  // info 基础 URL(已脱敏)
  baseUrl?: string;
}

// info 更新检查结果
export interface UpdateCheckResult {
  // info 当前版本
  currentVersion: string;
  // info 最新版本
  latestVersion: string;
  // info 是否最新
  isUpToDate: boolean;
  // info 发布名称
  releaseName?: string;
  // info 发布 URL
  releaseUrl?: string;
  // info 发布时间
  publishedAt?: string;
  // info 错误信息(如有)
  error?: string;
}

// info 应用基本信息
export interface AppInfo {
  // info 应用版本号
  version: string;
  // info 应用名称
  name: string;
  // info 是否打包模式
  isPackaged: boolean;
  // info 区域设置
  locale: string;
  // info 用户数据目录
  userDataPath: string;
  // info 日志目录
  logsPath: string;
  // info 临时目录
  tempPath: string;
  // info Node.js 版本
  nodeVersion: string;
  // info Electron 版本
  electronVersion: string;
  // info Chrome 版本
  chromeVersion: string;
  // info V8 版本
  v8Version: string;
  // info 操作系统平台
  platform: string;
  // info 操作系统版本
  osRelease: string;
  // info CPU 架构
  arch: string;
  // info 总内存(GB,已格式化)
  totalMemory: string;
  // info 空闲内存(GB,已格式化)
  freeMemory: string;
  // info CPU 核心数
  cpuCount: number;
  // info 主机名
  hostname: string;
}
