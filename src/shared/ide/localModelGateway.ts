// info 本地模型网关跨进程契约：配置结构、入站协议映射与地址拼装纯函数

// info 网关入站协议枚举（决定暴露的协议路径）
export const LOCAL_MODEL_GATEWAY_PROTOCOLS = [
  'anthropic-messages',
  'openai-chat',
  'openai-responses',
  'gemini',
] as const;

// info 网关入站协议类型
export type LocalModelGatewayProtocol =
  (typeof LOCAL_MODEL_GATEWAY_PROTOCOLS)[number];

// info 底层供应商协议类型（取值来自供应商账户的 apiProtocol 字段）
export type LocalModelGatewayProviderProtocol =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'google-gemini';

// info 网关监听默认起始端口（避让主流网关默认端口）
export const LOCAL_MODEL_GATEWAY_BASE_PORT = 23400;

// info 端口递增探测上限
export const LOCAL_MODEL_GATEWAY_MAX_PORT_ATTEMPTS = 100;

// info 回环地址常量
export const LOCAL_MODEL_GATEWAY_LOOPBACK_HOST = '127.0.0.1';

// info 网关自动生成的 API Key 前缀
export const LOCAL_MODEL_GATEWAY_API_KEY_PREFIX = 'sk-yuna-lgw-';

// info 单个网关持久化配置
export interface LocalModelGatewayConfig {
  // info 网关唯一 id
  id: string;
  // info 网关展示名称
  name: string;
  // info 底层供应商账户 id（OpenClaw provider account）
  providerId: string;
  // info 底层供应商展示名（缓存用于列表展示）
  providerLabel: string;
  // info 底层模型 id（上游真实模型名）
  modelId: string;
  // info 底层模型展示名（缓存用于列表展示）
  modelLabel: string;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 是否允许局域网访问
  lanEnabled: boolean;
  // info 每网关独立 API Key
  apiKey: string;
  // info 监听端口
  port: number;
  // info 期望运行态（true 时应用启动自动拉起）
  enabled: boolean;
  // info 用户勾选展示的地址主机（回环 + 局域网网卡 IP）
  visibleHosts: string[];
  // info 创建时间
  createdAt: number;
  // info 更新时间
  updatedAt: number;
}

// info 网关运行时状态
export interface LocalModelGatewayRuntimeStatus {
  // info 是否正在监听
  running: boolean;
  // info 是否处于启停过程中
  starting: boolean;
  // info 最近一次启动失败信息
  error?: string;
}

// info 列表项：配置 + 实时状态 + 全量可用网卡
export interface LocalModelGatewayView extends LocalModelGatewayConfig {
  // info 运行时状态
  status: LocalModelGatewayRuntimeStatus;
  // info 当前可用网卡地址（回环 + 局域网 IPv4）
  availableHosts: string[];
}

// info 列表响应载荷
export interface LocalModelGatewayListPayload {
  // info 网关视图列表
  gateways: LocalModelGatewayView[];
  // info 当前可用网卡地址
  availableHosts: string[];
}

// info 创建入参
export interface LocalModelGatewayCreateInput {
  // info 网关展示名称
  name: string;
  // info 底层供应商账户 id
  providerId: string;
  // info 底层供应商展示名
  providerLabel: string;
  // info 底层模型 id
  modelId: string;
  // info 底层模型展示名
  modelLabel: string;
  // info 入站协议
  protocol: LocalModelGatewayProtocol;
  // info 是否允许局域网访问
  lanEnabled: boolean;
  // info 勾选展示的地址主机
  visibleHosts: string[];
}

// info 更新入参（部分字段）
export interface LocalModelGatewayUpdateInput
  extends Partial<LocalModelGatewayCreateInput> {
  // info 目标网关 id
  id: string;
}

// info 协议展示文案 key（交由渲染层 i18n 翻译）
export const LOCAL_MODEL_GATEWAY_PROTOCOL_LABEL_KEYS: Record<
  LocalModelGatewayProtocol,
  string
> = {
  'anthropic-messages': 'settings.localModelGateway.protocol.anthropicMessages',
  'openai-chat': 'settings.localModelGateway.protocol.openaiChat',
  'openai-responses': 'settings.localModelGateway.protocol.openaiResponses',
  gemini: 'settings.localModelGateway.protocol.gemini',
};

// info 入站协议到暴露路径的映射
const PROTOCOL_PATHS: Record<LocalModelGatewayProtocol, string> = {
  'anthropic-messages': '/v1/messages',
  'openai-chat': '/v1/chat/completions',
  'openai-responses': '/v1/responses',
  gemini: '/v1beta',
};

// info 判断是否为合法入站协议
export function isLocalModelGatewayProtocol(
  value: unknown,
): value is LocalModelGatewayProtocol {
  return (
    typeof value === 'string' &&
    (LOCAL_MODEL_GATEWAY_PROTOCOLS as readonly string[]).includes(value)
  );
}

// info 归一化入站协议（非法值回退 OpenAI Chat）
export function normalizeLocalModelGatewayProtocol(
  value: unknown,
): LocalModelGatewayProtocol {
  return isLocalModelGatewayProtocol(value) ? value : 'openai-chat';
}

// info 按底层供应商协议推导默认入站协议
export function resolveDefaultGatewayProtocol(
  providerProtocol?: string | null,
): LocalModelGatewayProtocol {
  switch (providerProtocol) {
    case 'anthropic-messages':
      return 'anthropic-messages';
    case 'openai-responses':
      return 'openai-responses';
    case 'google-gemini':
      return 'gemini';
    case 'openai-completions':
      return 'openai-chat';
    default:
      return 'openai-chat';
  }
}

// info 获取入站协议对应的暴露路径
export function getLocalModelGatewayProtocolPath(
  protocol: LocalModelGatewayProtocol,
): string {
  return PROTOCOL_PATHS[protocol];
}

// info IPv6 地址在 URL 中需要方括号包裹
export function formatLocalModelGatewayHost(host: string): string {
  return host.includes(':') ? `[${host}]` : host;
}

// info 拼装网关基地址（协议 + 主机 + 端口）
export function buildLocalModelGatewayBaseUrl(
  host: string,
  port: number,
): string {
  return `http://${formatLocalModelGatewayHost(host)}:${port}`;
}

// info 拼装完整地址（基地址 + 协议路径）
export function buildLocalModelGatewayAddress(
  host: string,
  port: number,
  protocol: LocalModelGatewayProtocol,
): string {
  return `${buildLocalModelGatewayBaseUrl(host, port)}${getLocalModelGatewayProtocolPath(protocol)}`;
}

// info 从已占用端口集合中挑选下一个可用端口（确定性递增，便于测试）
export function pickLocalModelGatewayPort(
  usedPorts: ReadonlySet<number>,
  basePort: number = LOCAL_MODEL_GATEWAY_BASE_PORT,
): number {
  for (let offset = 0; offset < LOCAL_MODEL_GATEWAY_MAX_PORT_ATTEMPTS; offset += 1) {
    const candidate = basePort + offset;
    if (!usedPorts.has(candidate)) {
      return candidate;
    }
  }
  return basePort;
}
