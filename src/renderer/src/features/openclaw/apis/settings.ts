import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 设置数据类型（与后端 OpenClawControl 对齐） */
export type SettingsData = {
  /* 主题 */
  theme?: 'light' | 'dark' | 'system';
  /* 网关自动启动 */
  gatewayAutoStart?: boolean;
  /* 网关端口 */
  gatewayPort?: number;
  /* 网关令牌 */
  gatewayToken?: string;
  /* 代理启用 */
  proxyEnabled?: boolean;
  /* 代理服务器 */
  proxyServer?: string;
  /* HTTP代理 */
  proxyHttpServer?: string;
  /* HTTPS代理 */
  proxyHttpsServer?: string;
  /* 全局代理 */
  proxyAllServer?: string;
  /* 代理绕过规则 */
  proxyBypassRules?: string;
  /* 侧边栏折叠 */
  sidebarCollapsed?: boolean;
  /* 开发者模式 */
  devModeUnlocked?: boolean;
  /* 引导完成标记 */
  setupComplete?: boolean;
};

/* Token 使用记录 */
type TokenUsageRecord = {
  timestamp: number;
  model?: string;
  provider?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  totalTokens?: number;
  cost?: number;
};

/* Token 使用历史 */
type TokenUsageHistory = {
  records: TokenUsageRecord[];
  total: number;
};

export type { TokenUsageRecord, TokenUsageHistory };

/* 日志内容响应 */
interface LogsQueryResponse {
  content: string;
}

/* 日志目录响应 */
interface LogsDirResponse {
  dir: string | null;
}

export type { LogsQueryResponse, LogsDirResponse };

/**
 * 获取全部设置配置（自动触发）
 * 页面进入时自动请求，参照 useAgentList 模式
 */
export const useSettingsGet = () =>
  useRequest<SettingsData>({
    url: NodeIPCServerUrl.OpenClawControlQuery,
    method: 'get',
  });

/**
 * 修改设置配置（手动触发）
 * 通过 refetch({ data: { theme, ... } }) 传入参数
 */
export const useSettingsEdit = () =>
  useRequest<string, Partial<SettingsData>>({
    url: NodeIPCServerUrl.OpenClawControlEdit,
    method: 'post',
  }, { manual: true });

/* 获取Token使用历史 */
export const useTokenUsageHistory = (days?: number) =>
  useRequest<TokenUsageHistory, { days?: number }>({
    url: NodeIPCServerUrl.OpenClawUsageStats,
    method: 'post',
    data: { days },
  });

/* 查询日志内容（手动触发） */
export const useLogsQuery = () =>
  useRequest<LogsQueryResponse>({
    url: NodeIPCServerUrl.OpenClawLogsQuery,
    method: 'get',
  }, { manual: true });

/* 获取日志目录（手动触发） */
export const useLogsDir = () =>
  useRequest<LogsDirResponse>({
    url: NodeIPCServerUrl.OpenClawLogsDir,
    method: 'get',
  }, { manual: true });
