// info MCP 2026-07-28 wire 模型：会话与 host 之间的唯一协议版本
// info 每个请求自带版本、能力与身份；结果用 resultType 标记类型
// info host 对 modern 直接转发，对 legacy 用 initialize 适配成同一语义

import { isRecord } from './contract';

// info 会话对 host 声明的协议版本
export const MCP_PROTOCOL_VERSION = '2026-07-28';

// info legacy adapter 与握手时代 server 协商的最高版本
export const MCP_LEGACY_PROTOCOL_VERSION = '2025-11-25';

// info JSON-RPC 与 MCP 版本协商错误码
export const MCPErrorCode = {
  // info 方法不存在
  MethodNotFound: -32601,
  // info 参数非法（现代协议缺 `_meta` 版本/能力时使用）
  InvalidParams: -32602,
  // info 头部版本不匹配
  HeaderMismatch: -32020,
  // info 缺少必需的客户端能力
  MissingRequiredClientCapability: -32021,
  // info 不支持的协议版本；data.supported 列出可用版本
  UnsupportedProtocolVersion: -32022,
} as const;

// info 现代协议专属错误码（-32020 / -32021 / -32022）
export function isModernErrorCode(code: number): boolean {
  return (
    code === MCPErrorCode.HeaderMismatch ||
    code === MCPErrorCode.MissingRequiredClientCapability ||
    code === MCPErrorCode.UnsupportedProtocolVersion
  );
}

// info 从错误 data 读取 server 声明的可用协议版本（非数组返回空）
export function supportedVersionsOf(data: unknown): string[] {
  if (!isRecord(data) || !Array.isArray(data.supported)) return [];
  return data.supported.filter((version): version is string => typeof version === 'string');
}

// info 保留的 `_meta` 键
export const MCPMeta = {
  protocolVersion: 'io.modelcontextprotocol/protocolVersion',
  clientCapabilities: 'io.modelcontextprotocol/clientCapabilities',
  clientInfo: 'io.modelcontextprotocol/clientInfo',
  serverInfo: 'io.modelcontextprotocol/serverInfo',
  subscriptionId: 'io.modelcontextprotocol/subscriptionId',
  progressToken: 'progressToken',
} as const;

// info 客户端在 host 侧的身份
export const MCP_CLIENT_INFO = { name: 'yuna-mcp-host', version: '1.0.0' };

// info 客户端能力：只回答 roots/list
export const MCP_CLIENT_CAPABILITIES: Record<string, unknown> = { roots: {} };

// info 客户端能力：在 roots 基础上声明 form 模式的 elicitation/create
export const MCP_ELICITING_CLIENT_CAPABILITIES: Record<string, unknown> = {
  roots: {},
  elicitation: { form: {} },
};

// info 可缓存方法集合
const CACHEABLE_METHODS: Record<string, true> = {
  'server/discover': true,
  'tools/list': true,
  'prompts/list': true,
  'resources/list': true,
  'resources/templates/list': true,
  'resources/read': true,
};

// info 是否可缓存
export function isCacheableMethod(method: string): boolean {
  return Object.hasOwn(CACHEABLE_METHODS, method);
}

// info 每次请求必须携带的 `_meta`；能力默认沿用只回答 roots 的旧行为
export function requestMeta(
  capabilities: Record<string, unknown> = MCP_CLIENT_CAPABILITIES,
): Record<string, unknown> {
  return {
    [MCPMeta.protocolVersion]: MCP_PROTOCOL_VERSION,
    [MCPMeta.clientCapabilities]: capabilities,
    [MCPMeta.clientInfo]: MCP_CLIENT_INFO,
  };
}

// info 合并调用方 `_meta` 与必带请求元数据（不修改入参）
export function withRequestMeta(
  params: Record<string, unknown> | undefined,
  capabilities: Record<string, unknown> = MCP_CLIENT_CAPABILITIES,
): Record<string, unknown> {
  const callerMeta = isRecord(params?._meta) ? params._meta : undefined;
  return { ...params, _meta: { ...callerMeta, ...requestMeta(capabilities) } };
}

// info 读取请求 `_meta` 中声明的客户端能力
function clientCapabilitiesOf(meta: unknown): Record<string, unknown> | undefined {
  if (!isRecord(meta)) return undefined;
  const capabilities = meta[MCPMeta.clientCapabilities];
  return isRecord(capabilities) ? capabilities : undefined;
}

// info 请求是否声明了 elicitation 能力
export function hasElicitationCapability(meta: unknown): boolean {
  return clientCapabilitiesOf(meta)?.elicitation !== undefined;
}

// info 能力摘要：用于把能力维度加入缓存键
export function clientCapabilitiesKeyOf(meta: unknown): 'roots' | 'roots+elicitation' {
  return hasElicitationCapability(meta) ? 'roots+elicitation' : 'roots';
}

// info 结果类型
export type McpResultType = 'complete' | 'input_required';

// info 根据 resultType 分类；未知类型抛错
export function resultTypeOf(result: unknown): McpResultType {
  if (!isRecord(result)) throw new Error('MCP result is not an object');
  const type = result.resultType;
  if (type === undefined || type === 'complete') return 'complete';
  if (type === 'input_required') return 'input_required';
  throw new Error(`Unsupported MCP result type: ${String(type)}`);
}

// info 判断结果是否为 MRTR 的 input_required（需回传 inputResponses 后重试）
export function isInputRequiredResult(result: unknown): boolean {
  return isRecord(result) && result.resultType === 'input_required';
}

// info 从 input_required 结果读取 requestState；无则返回 undefined
export function requestStateOf(result: unknown): string | undefined {
  if (!isRecord(result)) return undefined;
  return typeof result.requestState === 'string' ? result.requestState : undefined;
}

// info 订阅过滤器
export interface McpSubscriptionFilter {
  toolsListChanged?: boolean;
  promptsListChanged?: boolean;
  resourcesListChanged?: boolean;
  resourceSubscriptions?: string[];
}

// info 订阅建立后的第一条通知
export const MCP_SUBSCRIPTION_ACKNOWLEDGED = 'notifications/subscriptions/acknowledged';

// info 判断过滤器是否包含资源订阅
export function hasResourceSubscriptions(filter: McpSubscriptionFilter): boolean {
  return (filter.resourceSubscriptions?.length ?? 0) > 0;
}

// info 从通知 `_meta` 取订阅 id
export function subscriptionIdOf(params: unknown): string | number | undefined {
  const meta = isRecord(params) && isRecord(params._meta) ? params._meta : undefined;
  const id = meta?.[MCPMeta.subscriptionId];
  return typeof id === 'string' || typeof id === 'number' ? id : undefined;
}

// info 列表变更通知到缓存方法的映射
export const LIST_CHANGES = [
  {
    notification: 'notifications/tools/list_changed',
    methods: ['tools/list'],
  },
  {
    notification: 'notifications/prompts/list_changed',
    methods: ['prompts/list'],
  },
  {
    notification: 'notifications/resources/list_changed',
    methods: ['resources/list', 'resources/templates/list'],
  },
] as const;

// info 全部列表方法
export const LIST_METHODS: readonly string[] = LIST_CHANGES.flatMap((change) => change.methods);

// info 通知方法名
export const MCP_NOTIFICATION = {
  progress: 'notifications/progress',
  cancelled: 'notifications/cancelled',
  toolsListChanged: 'notifications/tools/list_changed',
  promptsListChanged: 'notifications/prompts/list_changed',
  resourcesListChanged: 'notifications/resources/list_changed',
  resourcesUpdated: 'notifications/resources/updated',
} as const;

// info 把缓存方法集合转换为只读数组
export const CACHEABLE_METHOD_LIST: readonly string[] = Object.keys(CACHEABLE_METHODS);
