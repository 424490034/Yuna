// info MCP 形状适配：宿主配置/运行时与 yuna mcp:* 通道载荷互转
import type {
  CreateMcpServerParams,
  McpServerConfig,
  McpServerInstallSource,
  McpServerRuntimeInfo,
  McpServerRuntimeState,
  McpTransportType,
  UpdateMcpServerParams,
} from '../../../../../../../main/utils/aiRuntime/mcp/types';

// info yuna 传输类型（streamableHttp 在 yuna 侧归一为 http）
export type YunaMcpTransport = 'stdio' | 'sse' | 'http';

// info yuna server 配置（保留部分宿主扩展字段，供保存时避免覆盖）
export interface YunaMcpServerConfig {
  id: string;
  name: string;
  enabled?: boolean;
  transport?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  autoStart?: boolean;
  timeout?: number;
  isBuiltin?: boolean;
  builtinId?: string;
  source?: string;
  autoApproveTools?: string[];
  disabledTools?: string[];
  disabledAutoApproveTools?: string[];
  isTrusted?: boolean;
  sortOrder?: number;
  shareWithOpenclaw?: boolean;
  isActive?: boolean;
}

// info yuna 运行时状态（工具/资源/提示词仅取计数）
export interface YunaMcpServerStatus {
  id: string;
  status?: string;
  error?: string;
  tools?: ReadonlyArray<unknown>;
  resources?: ReadonlyArray<unknown>;
  prompts?: ReadonlyArray<unknown>;
}

// info yuna 保存载荷（附带宿主扩展字段）
export interface YunaSaveServerPayload {
  id?: string;
  name: string;
  enabled: boolean;
  transport: YunaMcpTransport;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
  autoStart?: boolean;
  timeout?: number;
  autoApproveTools?: string[];
  disabledTools?: string[];
  disabledAutoApproveTools?: string[];
  isTrusted?: boolean;
  sortOrder?: number;
  shareWithOpenclaw?: boolean;
  source?: string;
}

// info 宿主传输类型集合（含 inMemory 内置传输）
const HOST_TRANSPORTS = new Set<string>(['stdio', 'sse', 'streamableHttp', 'inMemory']);

// info 宿主来源集合
const HOST_SOURCES = new Set<string>([
  'builtin',
  'manual',
  'imported',
  'market',
  'protocol',
  'unknown',
]);

// info yuna 传输 → 宿主传输
export const toHostTransport = (transport: string | undefined): McpTransportType => {
  if (transport === 'http') return 'streamableHttp';
  if (transport && HOST_TRANSPORTS.has(transport)) return transport as McpTransportType;
  return 'stdio';
};

// info 宿主传输 → yuna 传输
export const toYunaTransport = (transport: McpTransportType | undefined): YunaMcpTransport => {
  if (transport === 'streamableHttp' || transport === 'inMemory') return 'http';
  return transport === 'sse' ? 'sse' : 'stdio';
};

// info yuna 状态 → 宿主运行时状态
export const toHostStatus = (status: string | undefined): McpServerRuntimeState => {
  if (status === 'connected' || status === 'connecting') return status;
  if (status === 'reconnecting') return 'reconnecting';
  if (status === 'pending-trust') return 'pending-trust';
  if (status === 'crashed') return 'crashed';
  if (status === 'error') return 'error';
  return 'disconnected';
};

// info 宿主状态 → yuna 状态
export const toYunaStatus = (status: McpServerRuntimeState): string => {
  if (status === 'reconnecting') return 'connecting';
  if (status === 'pending-trust' || status === 'crashed') return 'error';
  if (status === 'disconnected') return 'stopped';
  return status;
};

// info 宿主来源 → 合法来源（非法值丢弃）
const toHostSource = (source: string | undefined): McpServerInstallSource | undefined => {
  if (source && HOST_SOURCES.has(source)) return source as McpServerInstallSource;
  return undefined;
};

// info yuna server → 宿主配置
export const toHostServer = (server: YunaMcpServerConfig): McpServerConfig => ({
  id: server.id,
  name: server.name,
  transport: toHostTransport(server.transport),
  command: server.command,
  args: server.args,
  env: server.env,
  baseUrl: server.url,
  headers: server.headers,
  autoStart: server.autoStart !== false,
  autoApproveTools: server.autoApproveTools ?? [],
  disabledTools: server.disabledTools ?? [],
  disabledAutoApproveTools: server.disabledAutoApproveTools ?? [],
  isTrusted: server.isTrusted === true,
  sortOrder: server.sortOrder ?? 0,
  isActive: server.isActive ?? server.enabled !== false,
  shareWithOpenclaw: server.shareWithOpenclaw === true,
  timeout: server.timeout,
  isBuiltin: server.isBuiltin === true,
  builtinId: server.builtinId,
  source: toHostSource(server.source),
  createdAt: 0,
  updatedAt: 0,
});

// info yuna 状态 → 宿主运行时（工具详情仍由旧路由加载）
export const toHostRuntime = (status: YunaMcpServerStatus): McpServerRuntimeInfo => ({
  serverId: status.id,
  status: toHostStatus(status.status),
  toolCount: status.tools?.length ?? 0,
  error: status.error,
});

// info 新增参数 → yuna 保存载荷
export const toYunaCreatePayload = (
  params: CreateMcpServerParams,
): YunaSaveServerPayload => ({
  name: params.name,
  enabled: params.isActive !== false,
  transport: toYunaTransport(params.transport),
  command: params.command,
  args: params.args,
  env: params.env,
  url: params.baseUrl,
  headers: params.headers,
  autoStart: params.autoStart,
  timeout: params.timeout,
  autoApproveTools: params.autoApproveTools,
  disabledTools: params.disabledTools,
  disabledAutoApproveTools: params.disabledAutoApproveTools,
  isTrusted: params.isTrusted,
  sortOrder: params.sortOrder,
  shareWithOpenclaw: params.shareWithOpenclaw,
  source: params.source,
});

// info 更新参数 → yuna 保存载荷（未显式提供的宿主扩展字段沿用现值）
export const toYunaUpdatePayload = (
  serverId: string,
  patch: UpdateMcpServerParams,
  existing?: YunaMcpServerConfig,
): YunaSaveServerPayload => {
  // info 未显式提供的传输沿用现值
  const hostTransport = patch.transport ?? toHostTransport(existing?.transport);

  return {
    id: serverId,
    name: patch.name ?? existing?.name ?? '',
    enabled: (patch.isActive ?? existing?.isActive ?? existing?.enabled) !== false,
    transport: toYunaTransport(hostTransport),
    command: patch.command ?? existing?.command,
    args: patch.args ?? existing?.args,
    env: patch.env ?? existing?.env,
    url: patch.baseUrl ?? existing?.url,
    headers: patch.headers ?? existing?.headers,
    autoStart: patch.autoStart ?? existing?.autoStart,
    timeout: patch.timeout ?? existing?.timeout,
    autoApproveTools: patch.autoApproveTools ?? existing?.autoApproveTools ?? [],
    disabledTools: existing?.disabledTools ?? patch.disabledTools ?? [],
    disabledAutoApproveTools:
      existing?.disabledAutoApproveTools ?? patch.disabledAutoApproveTools ?? [],
    isTrusted: existing?.isTrusted ?? patch.isTrusted ?? false,
    sortOrder: existing?.sortOrder ?? patch.sortOrder ?? 0,
    shareWithOpenclaw:
      patch.shareWithOpenclaw ?? existing?.shareWithOpenclaw ?? false,
    source: existing?.source ?? patch.source,
  };
};
