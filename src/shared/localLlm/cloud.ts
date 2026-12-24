/**
 * OpenRouter 云模型：类型、费用单位（微美元）、显示格式与采样支持判断。
 */

// 云模型 id 前缀
export const CLOUD_ID_PREFIX = 'openrouter/';
// 每日限额
export const DEFAULT_DAILY_LIMIT_USD = 1;
export const MIN_DAILY_LIMIT_USD = 0.01;
// 上下文与回复上限
export const DEFAULT_CONTEXT_LIMIT = 32_768;
export const MIN_CONTEXT_LIMIT = 2048;
export const DEFAULT_REPLY_LIMIT = 8192;
export const MIN_REPLY_LIMIT = 256;
// 同时运行的云模型练习会话数
export const MAX_CLOUD_SESSIONS = 4;

// 价格（微美元）
export interface CloudPrices {
  promptMax: number;
  completionMax: number;
  request: number;
  image: number;
  prompt: number;
  completion: number;
}

// 推理（思考）支持
export interface CloudReasoning {
  mandatory: boolean;
  efforts: string[];
  supportsMaxTokens: boolean;
}

// 一个可用云模型
export interface CloudModelInfo {
  slug: string;
  name: string;
  description: string;
  contextLength: number;
  // 模型支持的参数（旧缓存可能缺失）
  supportedParameters?: string[];
  maxReply: number | null;
  prices: CloudPrices;
  free: boolean;
  vision: boolean;
  tools: boolean;
  reasoning: CloudReasoning | null;
  supported: string[];
  created: number;
  expires: string | null;
}

// 用户添加的云模型
export interface CloudModelDef {
  slug: string;
  contextLimit: number;
  replyLimit: number;
  allowApps: boolean;
  info: CloudModelInfo;
  addedAt: number;
}

// 可修改字段
export type CloudModelPatch = Partial<Pick<CloudModelDef, 'contextLimit' | 'replyLimit' | 'allowApps'>>;

// 带来源标记的云模型
export type CloudModelTag = CloudModelDef & { provider: 'openrouter' };

// 云选项
export interface CloudOptions {
  dailyLimitUsd: number | null;
  allowTraining: boolean;
}

// 密钥信息
export interface CloudKeyInfo {
  label: string;
  limitRemaining: number | null;
  usageToday: number;
  freeTier: boolean;
  freeRequestsLeft: number | null;
}

// 花费
export interface CloudSpend {
  day: string;
  spent: number;
  reserved: number;
  models: Record<string, number>;
  days: { day: string; spent: number }[];
}

// 云状态
export interface CloudState {
  rev: number;
  keySaved: boolean;
  key: CloudKeyInfo | null;
  error: string | null;
  options: CloudOptions;
  models: CloudModelDef[];
  spend: CloudSpend;
  spendError: string | null;
}

// 目录
export interface CloudCatalog {
  models: CloudModelInfo[];
  at: number;
}

// 云错误类型
export type CloudErrorKind =
  | 'cloud_limit'
  | 'cloud_key'
  | 'cloud_credits'
  | 'cloud_rate'
  | 'cloud_not_allowed'
  | 'cloud_policy'
  | 'cloud_request'
  | 'cloud_error';

// 重试也没用的错误
export const FATAL_CLOUD_ERRORS: readonly CloudErrorKind[] = [
  'cloud_limit',
  'cloud_key',
  'cloud_credits',
  'cloud_rate',
  'cloud_not_allowed',
];

// 是否致命错误
export const isFatalCloudError = (code: unknown): boolean =>
  typeof code === 'string' && (FATAL_CLOUD_ERRORS as readonly string[]).includes(code);

// 是否云模型 id
export const isCloudModelId = (id: string): boolean =>
  id.startsWith(CLOUD_ID_PREFIX) && !id.toLowerCase().endsWith('.gguf');

// 由 slug 生成云模型 id
export const cloudModelId = (slug: string): string => CLOUD_ID_PREFIX + slug;

// 是否本机实例 / 本机模型
export const isLocalInstance = (i: { host?: unknown; cloud?: unknown }): boolean =>
  !i.host && !i.cloud;
export const isLocalModel = (m: { remote?: boolean; cloud?: unknown }): boolean =>
  !m.remote && !m.cloud;

// 微美元转美元
export const usd = (micro: number): number => micro / 1_000_000;

// 小金额格式
const smallUsd = (v: number): string => `$${v.toFixed(4).replace(/0{1,2}$/, '')}`;

// 格式化美元金额
export function formatUsd(micro: number): string {
  const v = usd(micro);
  if (v === 0) return '$0.00';
  if (v < 0.0001) return '<$0.0001';
  if (v < 0.1) return smallUsd(v);
  return `$${v.toFixed(2)}`;
}

// 每百万 token 的美元
export const formatPerMillion = (microPerToken: number): string =>
  microPerToken === 0
    ? 'Free'
    : `$${microPerToken >= 0.1 ? microPerToken.toFixed(2) : microPerToken.toPrecision(2)}`;

// 采样支持
export interface SamplerSupport {
  temperature: boolean;
  topP: boolean;
  topK: boolean;
  minP: boolean;
  repeatPenalty: boolean;
  presencePenalty: boolean;
  frequencyPenalty: boolean;
  seed: boolean;
  stop: boolean;
  jsonSchema: boolean;
  dry: boolean;
  xtc: boolean;
  avoidWords: boolean;
  thinking: boolean;
  thinkingOff: boolean;
  reasoningEffort: boolean;
  thinkingBudget: boolean;
}

// 根据模型 supported / reasoning 判断采样支持
export function samplerSupport(
  info: Pick<CloudModelInfo, 'supported' | 'reasoning'>,
): SamplerSupport {
  const has = (p: string): boolean => info.supported.includes(p);
  const r = info.reasoning;
  return {
    temperature: has('temperature'),
    topP: has('top_p'),
    topK: has('top_k'),
    minP: has('min_p'),
    repeatPenalty: has('repetition_penalty'),
    presencePenalty: has('presence_penalty'),
    frequencyPenalty: has('frequency_penalty'),
    seed: has('seed'),
    stop: has('stop'),
    jsonSchema: has('structured_outputs'),
    dry: false,
    xtc: false,
    avoidWords: false,
    thinking: !!r,
    thinkingOff: !!r && !r.mandatory,
    reasoningEffort: !!r && (has('reasoning_effort') || r.efforts.length > 0),
    thinkingBudget: !!r && r.supportsMaxTokens,
  };
}
