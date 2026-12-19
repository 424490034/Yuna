// info 本地模型网关跨进程契约：配置结构、入站协议映射与地址拼装纯函数

import { stripGeminiGatewayModelSuffix } from '../utils/apiGateway';
import { LOCAL_LLM_PROVIDER_ID } from '../localLlm/contracts';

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

// info 网关配置模式：单供应商 / 多供应商
export type LocalModelGatewayMode = 'single' | 'multi';

// info 网关监听默认起始端口（避让主流网关默认端口）
export const LOCAL_MODEL_GATEWAY_BASE_PORT = 23400;

// info 端口递增探测上限
export const LOCAL_MODEL_GATEWAY_MAX_PORT_ATTEMPTS = 100;

// info 回环地址常量
export const LOCAL_MODEL_GATEWAY_LOOPBACK_HOST = '127.0.0.1';

// info 网关自动生成的 API Key 前缀
export const LOCAL_MODEL_GATEWAY_API_KEY_PREFIX = 'sk-yuna-lgw-';

// info 默认连续错误阈值
export const LOCAL_MODEL_GATEWAY_DEFAULT_ERROR_THRESHOLD = 3;

// info 默认冷却时间（毫秒）
export const LOCAL_MODEL_GATEWAY_DEFAULT_COOLDOWN_MS = 60_000;

// info 连续错误阈值上限
export const LOCAL_MODEL_GATEWAY_MAX_ERROR_THRESHOLD = 10;

// info 冷却时间下限（毫秒）
export const LOCAL_MODEL_GATEWAY_MIN_COOLDOWN_MS = 1_000;

// info 冷却时间上限（毫秒，24 小时）
export const LOCAL_MODEL_GATEWAY_MAX_COOLDOWN_MS = 24 * 60 * 60 * 1_000;

// info 模型绑定提供商标识（决定网关转发上游时注入的身份头配方；缺省不注入）
// info 预置配方按上游客户端指纹区分：opencode-go=OpenCode Go 套餐、claude-code/codex=对应 CLI 指纹
export const LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES = [
  'default',
  'opencode-go',
  'claude-code',
  'codex',
] as const;

// info 提供商标识类型
export type LocalModelGatewayProviderIdentity =
  (typeof LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES)[number];

// info 标识展示文案 key（交由渲染层 i18n 翻译）
export const LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITY_LABEL_KEYS: Record<
  LocalModelGatewayProviderIdentity,
  string
> = {
  default: 'settings.localModelGateway.identity.default',
  'opencode-go': 'settings.localModelGateway.identity.opencodeGo',
  'claude-code': 'settings.localModelGateway.identity.claudeCode',
  codex: 'settings.localModelGateway.identity.codex',
};

// info 判断是否合法提供商标识
export function isLocalModelGatewayProviderIdentity(
  value: unknown,
): value is LocalModelGatewayProviderIdentity {
  return (
    typeof value === 'string' &&
    (LOCAL_MODEL_GATEWAY_PROVIDER_IDENTITIES as readonly string[]).includes(
      value,
    )
  );
}

// info 单个供应商下的模型绑定
export interface LocalModelGatewayModelBinding {
  // info 底层模型 id（上游真实模型名）
  modelId: string;
  // info 底层模型展示名（缓存用于列表展示）
  modelLabel: string;
  // info 提供商标识（缺省/非法回退 default = 不注入身份头，行为与无配置一致）
  providerIdentity?: LocalModelGatewayProviderIdentity;
  // info 会话头默认填充开关（仅 opencode-go 配方消费）：缺省 true = 客户端未传会话头时
  // info 网关兜底生成稳定伪会话（保证过上游 MissingSessionID 校验）；显式 false = 不填充，
  // info 无头请求原样透传（上游按自身策略拒绝或放行）
  identityFillSession?: boolean;
}

// info 供应商绑定（优先级 + 多模型）
export interface LocalModelGatewayProviderBinding {
  // info 底层供应商账户 id
  providerId: string;
  // info 底层供应商展示名
  providerLabel: string;
  // info 优先级（数字越小越优先，按供应商分组）
  priority: number;
  // info 该供应商下允许使用的模型（至少一个）
  models: LocalModelGatewayModelBinding[];
}

// info 网关级降级参数
export interface LocalModelGatewayFailoverConfig {
  // info 连续错误阈值（达到后触发降级）
  errorThreshold: number;
  // info 降级冷却时间（毫秒）
  cooldownMs: number;
  // info 降级时是否禁用整个供应商（false 时仅当前请求切换）
  disableProviderOnFailover: boolean;
}

// info 单个供应商运行时状态
export interface LocalModelGatewayProviderRuntimeStatus {
  // info 当前连续错误次数
  consecutiveErrors: number;
  // info 冷却截止时间戳（0 表示未冷却）
  cooldownUntil: number;
}

// info 单个网关持久化配置
export interface LocalModelGatewayConfig {
  // info 网关唯一 id
  id: string;
  // info 网关展示名称
  name: string;
  // info 配置模式
  mode: LocalModelGatewayMode;
  // info 供应商绑定列表（至少一个）
  providers: LocalModelGatewayProviderBinding[];
  // info 降级参数
  failover: LocalModelGatewayFailoverConfig;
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
  // info 各供应商连续错误与冷却状态
  providers: Record<string, LocalModelGatewayProviderRuntimeStatus>;
  // info 裸名模型锚点表（modelId → 锚定供应商 id）：裸名流量实际路由的供应商，
  // info 锚点健康时粘住不回切（迟滞），供面板展示与排障
  anchors: Record<string, string>;
}

// info 列表项：配置 + 实时状态 + 全量可用网卡
export interface LocalModelGatewayView extends LocalModelGatewayConfig {
  // info 运行时状态
  status: LocalModelGatewayRuntimeStatus;
  // info 当前可用网卡地址（回环 + 局域网 IPv4）
  availableHosts: string[];
}

// info 编码 CLI 本地 API 网关只读条目
export interface LocalModelGatewayReadonlyView {
  // info 只读条目 id（工具维度唯一）
  id: string;
  // info 工具 id
  toolId: string;
  // info 工具展示名
  toolLabel: string;
  // info 底层供应商账户 id
  providerId: string;
  // info 底层供应商展示名
  providerLabel: string;
  // info 底层模型 id
  modelId: string;
  // info 底层模型展示名
  modelLabel: string;
  // info 全局网关基地址
  baseUrl: string;
  // info 全局网关 API Key
  apiKey: string;
  // info 全局网关是否运行中
  running: boolean;
}

// info 列表响应载荷
export interface LocalModelGatewayListPayload {
  // info 网关视图列表
  gateways: LocalModelGatewayView[];
  // info 当前可用网卡地址
  availableHosts: string[];
  // info 编码 CLI 只读条目
  readonlyGateways: LocalModelGatewayReadonlyView[];
}

// info 创建入参
export interface LocalModelGatewayCreateInput {
  // info 网关展示名称
  name: string;
  // info 配置模式
  mode: LocalModelGatewayMode;
  // info 供应商绑定列表
  providers: LocalModelGatewayProviderBinding[];
  // info 降级参数
  failover: LocalModelGatewayFailoverConfig;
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

// info 手动恢复供应商入参
export interface LocalModelGatewayResetProviderInput {
  // info 目标网关 id
  id: string;
  // info 目标供应商 id
  providerId: string;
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

// info 入站协议映射到底层供应商协议（CLI 配置 builder 按此推导端点风格）
export function mapGatewayProtocolToProviderProtocol(
  protocol: LocalModelGatewayProtocol,
): LocalModelGatewayProviderProtocol {
  switch (protocol) {
    case 'anthropic-messages':
      return 'anthropic-messages';
    case 'openai-responses':
      return 'openai-responses';
    case 'gemini':
      return 'google-gemini';
    case 'openai-chat':
    default:
      return 'openai-completions';
  }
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

// info 归一化正整数（非法值回退默认值）
function normalizePositiveInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const int = Math.floor(value);
  return int > 0 ? int : fallback;
}

// info 归一化模型绑定列表（去空、按 modelId 去重）
export function normalizeLocalModelGatewayModels(
  value: unknown,
): LocalModelGatewayModelBinding[] {
  if (!Array.isArray(value)) return [];
  // info 有序集合保持用户选择顺序
  const seen = new Set<string>();
  const models: LocalModelGatewayModelBinding[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const source = item as Record<string, unknown>;
    const modelId =
      typeof source.modelId === 'string' ? source.modelId.trim() : '';
    if (!modelId || seen.has(modelId)) continue;
    seen.add(modelId);
    models.push({
      modelId,
      modelLabel:
        typeof source.modelLabel === 'string' && source.modelLabel.trim()
          ? source.modelLabel.trim()
          : modelId,
      // info 提供商标识：default/非法值不落盘（缺省语义即不注入身份头）
      ...(isLocalModelGatewayProviderIdentity(source.providerIdentity) &&
      source.providerIdentity !== 'default'
        ? { providerIdentity: source.providerIdentity }
        : {}),
      // info 会话头默认填充：缺省 true 不落盘；仅显式 false（关闭填充）落盘
      ...(source.identityFillSession === false ? { identityFillSession: false } : {}),
    });
  }
  return models;
}

// info 归一化供应商绑定列表（去空、按 providerId 去重、丢弃无模型的供应商）
export function normalizeLocalModelGatewayProviders(
  value: unknown,
): LocalModelGatewayProviderBinding[] {
  if (!Array.isArray(value)) return [];
  // info 有序集合保持用户添加顺序
  const seen = new Set<string>();
  const providers: LocalModelGatewayProviderBinding[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const source = item as Record<string, unknown>;
    const providerId =
      typeof source.providerId === 'string' ? source.providerId.trim() : '';
    if (!providerId || seen.has(providerId)) continue;
    // info 本地 LLM 使用专用显式分支，不允许被普通供应商绑定占用该保留 id
    if (providerId === LOCAL_LLM_PROVIDER_ID) continue;
    const models = normalizeLocalModelGatewayModels(source.models);
    if (models.length === 0) continue;
    seen.add(providerId);
    providers.push({
      providerId,
      providerLabel:
        typeof source.providerLabel === 'string' && source.providerLabel.trim()
          ? source.providerLabel.trim()
          : providerId,
      priority: normalizePositiveInt(source.priority, providers.length + 1),
      models,
    });
  }
  return providers;
}

// info 归一化降级参数（越界值夹取到合法区间）
export function normalizeLocalModelGatewayFailover(
  value: unknown,
): LocalModelGatewayFailoverConfig {
  const source =
    value && typeof value === 'object'
      ? (value as Record<string, unknown>)
      : {};
  const threshold = normalizePositiveInt(
    source.errorThreshold,
    LOCAL_MODEL_GATEWAY_DEFAULT_ERROR_THRESHOLD,
  );
  const cooldown = normalizePositiveInt(
    source.cooldownMs,
    LOCAL_MODEL_GATEWAY_DEFAULT_COOLDOWN_MS,
  );
  return {
    errorThreshold: Math.min(threshold, LOCAL_MODEL_GATEWAY_MAX_ERROR_THRESHOLD),
    cooldownMs: Math.min(
      Math.max(cooldown, LOCAL_MODEL_GATEWAY_MIN_COOLDOWN_MS),
      LOCAL_MODEL_GATEWAY_MAX_COOLDOWN_MS,
    ),
    disableProviderOnFailover: source.disableProviderOnFailover !== false,
  };
}

// info 归一化配置模式（供应商多于一个时强制多供应商）
export function normalizeLocalModelGatewayMode(
  value: unknown,
  providerCount: number,
): LocalModelGatewayMode {
  if (providerCount > 1) return 'multi';
  return value === 'multi' ? 'multi' : 'single';
}

// info 收集网关允许的模型名（去重、保持顺序）
export function collectLocalModelGatewayModelIds(
  providers: readonly LocalModelGatewayProviderBinding[],
): string[] {
  // info 有序集合保持供应商与模型声明顺序
  const seen = new Set<string>();
  const modelIds: string[] = [];
  for (const provider of providers) {
    for (const model of provider.models) {
      if (seen.has(model.modelId)) continue;
      seen.add(model.modelId);
      modelIds.push(model.modelId);
    }
  }
  return modelIds;
}

// info 按模型名挑选候选供应商（优先级升序，同优先级保持声明顺序）
export function sortLocalModelGatewayProvidersForModel(
  providers: readonly LocalModelGatewayProviderBinding[],
  modelId: string,
): LocalModelGatewayProviderBinding[] {
  return providers
    .map((provider, index) => ({ provider, index }))
    .filter(({ provider }) =>
      provider.models.some((model) => model.modelId === modelId),
    )
    .sort((left, right) => {
      if (left.provider.priority !== right.provider.priority) {
        return left.provider.priority - right.provider.priority;
      }
      return left.index - right.index;
    })
    .map(({ provider }) => provider);
}

// info 判断上游状态是否计入连续错误（429 / 5xx）
export function isLocalModelGatewayFailoverStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

// info 归一化客户端请求的模型名（剥离 Gemini 哨兵后缀）
export function normalizeLocalModelGatewayRequestedModel(model: string): string {
  return stripGeminiGatewayModelSuffix(model.trim());
}

// info 网关模型地址分隔符（providerId:modelId，与全局 API 网关 formatGatewayModelId 同构）
const LOCAL_GATEWAY_MODEL_ADDRESS_SEPARATOR = ':';

// info 网关模型地址：providerId:modelId（外部客户端经 /v1/models 拉到地址型 id 后原样回传，
// info 网关按地址锁定供应商路由；providerId 本身含冒号时无法唯一拆分，此类 id 不生成地址）
export interface LocalModelGatewayModelAddress {
  // info 锁定的底层供应商账户 id
  providerId: string;
  // info 裸模型 id
  modelId: string;
}

// info 拼装网关模型地址（providerId:modelId）
export function formatLocalGatewayModelAddress(
  providerId: string,
  modelId: string,
): string {
  if (providerId.includes(LOCAL_GATEWAY_MODEL_ADDRESS_SEPARATOR)) {
    throw new Error(
      `Provider id "${providerId}" contains ":" and cannot be addressed through the local model gateway`,
    );
  }
  return `${providerId}${LOCAL_GATEWAY_MODEL_ADDRESS_SEPARATOR}${modelId}`;
}

// info 拆分网关模型地址（首个冒号前为 providerId）；非地址形态（无冒号）返回 null
export function parseLocalGatewayModelAddress(
  value: string,
): LocalModelGatewayModelAddress | null {
  const trimmed = value.trim();
  const index = trimmed.indexOf(LOCAL_GATEWAY_MODEL_ADDRESS_SEPARATOR);
  if (index <= 0 || index === trimmed.length - 1) return null;
  const providerId = trimmed.slice(0, index).trim();
  const modelId = trimmed.slice(index + 1).trim();
  if (!providerId || !modelId) return null;
  return { providerId, modelId };
}

// info 按模型名解析网关供应商绑定（可选 providerId 精确锁定）
// info 有锁定时仅在命中的供应商内查找；无锁定时沿用按优先级挑选候选的既有行为
export function resolveLocalGatewayProviderBinding(
  providers: readonly LocalModelGatewayProviderBinding[],
  modelId: string,
  lockedProviderId?: string | null,
): LocalModelGatewayProviderBinding | null {
  if (lockedProviderId) {
    const provider = providers.find(
      (item) => item.providerId === lockedProviderId,
    );
    return provider?.models.some((model) => model.modelId === modelId)
      ? provider
      : null;
  }
  return sortLocalModelGatewayProvidersForModel(providers, modelId)[0] ?? null;
}
