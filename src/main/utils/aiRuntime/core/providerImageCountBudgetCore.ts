/**
 * providerImageCountBudgetCore — per-provider 图片条数预算纯核心（洋葱圈 Core 层）
 * 单次请求可携带的图片条数上限按 provider 差异解析：官方端点档仅在请求抵达
 * 自有宿主时生效，窄窗口模型与特定模型档再降档；条数无规则宿主与未知
 * provider 回退保守地板值（主流最严实测口径）。
 */

/** 全局图片条数预算地板（条数无规则宿主与未知 provider 的保守回退） */
export const GLOBAL_IMAGE_COUNT_FLOOR = 5;

/** 通用 custom openai-completions 网关图片条数预算（默认 20 张） */
export const CUSTOM_GATEWAY_IMAGE_COUNT_BUDGET = 20;

/**
 * 条数预算身份入参（预算身份的条数轴子集：厂商 + OAuth 类型 + 模型 id）；
 * apiProtocol/baseUrl 为身份统一字段，条数解析本身不消费（宿主判定由调用方
 * 以 budgetedHost 传入）。
 */
export interface ProviderImageCountBudgetIdentity {
  vendorId: string;
  apiProtocol?: string;
  baseUrl?: string;
  oauthProvider?: string;
  modelId?: string;
}

/** 条数预算行（通用档必填；官方端点档/窄窗档/模型档按需登记） */
interface ProviderImageCountBudgetRow {
  vendorId: string;
  oauthProvider?: string;
  /** 仅匹配未声明 oauthProvider 的普通自定义网关 */
  noOAuthProvider?: boolean;
  /** 协议限定（如通用 custom openai-completions 网关行） */
  apiProtocols?: readonly string[];
  /** 通用档：自定义网关与非预算宿主生效 */
  imageCountBudget: number;
  /** 官方端点档：请求抵达自有宿主时替代通用档 */
  officialImageCountBudget?: number;
  /** 窄窗口档：官方端点上按模型版本降档（与 narrowWindowMatch 成对登记） */
  officialNarrowWindowImageCountBudget?: number;
  /** 窄窗口模型判定（按 modelId 版本判定，如 4.6 前的 200k 窗 Claude 行） */
  narrowWindowMatch?: (modelId: string | undefined) => boolean;
  /** 模型档：按模型 id 降档（与宿主无关，与 modelTierMatch 成对登记） */
  modelTierImageCountBudget?: number;
  /** 模型档命中判定 */
  modelTierMatch?: (modelId: string | undefined) => boolean;
}

/** 版本三元组（major.minor.patch，缺省分量补零） */
type Revision = readonly [number, number, number];

/**
 * 条数预算表：anthropic 官方 600、4.6 前 200k 窗版本 100、网关通用 90；
 * codex 官方 2000、网关 200；deepseek 自有宿主 600、网关保守 5；cursor
 * 通用 60、default 路由与 Claude 系模型 20；gemini-cli 200；通用 custom
 * openai-completions 网关（无 OAuth 路由）保守 20。
 */
const PROVIDER_IMAGE_COUNT_BUDGET_ROWS: readonly ProviderImageCountBudgetRow[] = [
  { vendorId: 'anthropic', imageCountBudget: 90, officialImageCountBudget: 600, officialNarrowWindowImageCountBudget: 100, narrowWindowMatch: isNarrowWindowClaudeModelId },
  { vendorId: 'custom', oauthProvider: 'claude', imageCountBudget: 90, officialImageCountBudget: 600, officialNarrowWindowImageCountBudget: 100, narrowWindowMatch: isNarrowWindowClaudeModelId },
  { vendorId: 'custom', oauthProvider: 'codex', imageCountBudget: 200, officialImageCountBudget: 2000 },
  { vendorId: 'deepseek', imageCountBudget: 5, officialImageCountBudget: 600 },
  { vendorId: 'cursor', imageCountBudget: 60, modelTierImageCountBudget: 20, modelTierMatch: isCursorTwentyImageModelId },
  { vendorId: 'google-gemini-cli', imageCountBudget: 200 },
  { vendorId: 'custom', apiProtocols: ['openai-completions'], noOAuthProvider: true, imageCountBudget: CUSTOM_GATEWAY_IMAGE_COUNT_BUDGET },
];

/** 版本三元组字典序比较：负/零/正 */
function compareRevision(a: Revision, b: Revision): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** 从模型 id 提取 Claude 版本三元组（claude- 后首个数字段，支持 4-5 / 4.5 / 45 折叠形态） */
function parseClaudeRevision(modelId: string): Revision | undefined {
  const lower = modelId.trim().toLowerCase();
  const prefixIndex = lower.indexOf('claude-');
  if (prefixIndex < 0) return undefined;
  const tail = lower.slice(prefixIndex + 'claude-'.length);
  const digitIndex = tail.search(/[0-9]/);
  if (digitIndex < 0) return undefined;
  const out: [number, number, number] = [0, 0, 0];
  let count = 0;
  let index = digitIndex;
  while (count < 3) {
    let end = index;
    while (end < tail.length && tail.charCodeAt(end) >= 48 && tail.charCodeAt(end) <= 57) end++;
    const trailing = end < tail.length ? tail.charCodeAt(end) : 0;
    // info 数字段后紧跟字母是参数量/规格标记（如 32b），终止版本解析
    const isSizeToken = (trailing >= 97 && trailing <= 122) || (trailing >= 65 && trailing <= 90);
    if (isSizeToken) return count > 0 ? out : undefined;
    const value = Number(tail.slice(index, end));
    // info 分量超 255 视为日期等非版本数字（如 20250929），保留已解析分量
    if (!Number.isSafeInteger(value) || value < 0 || value > 255) return count > 0 ? out : undefined;
    out[count] = value;
    count += 1;
    const separator = tail[end];
    if (separator === undefined) break;
    const next = tail.charCodeAt(end + 1);
    if ((separator !== '.' && separator !== '-') || !(next >= 48 && next <= 57)) break;
    index = end + 1;
  }
  return out;
}

/** 判定模型 id 是否为窄窗口 Claude（4.6 前版本；折叠两位版本 10..45 同判，如 45 即 4.5） */
function isNarrowWindowClaudeModelId(modelId: string | undefined): boolean {
  const revision = modelId === undefined ? undefined : parseClaudeRevision(modelId);
  if (revision === undefined) return false;
  return (
    compareRevision(revision, [4, 6, 0]) < 0 ||
    (compareRevision(revision, [10, 0, 0]) >= 0 && compareRevision(revision, [46, 0, 0]) < 0)
  );
}

/** 判定 Cursor 模型 id 是否走 20 张降档（default 路由与 Claude 系模型） */
function isCursorTwentyImageModelId(modelId: string | undefined): boolean {
  if (modelId === undefined) return false;
  const lower = modelId.trim().toLowerCase();
  return lower === 'default' || lower.startsWith('claude');
}

/**
 * 解析图片条数预算：命中条数预算行后按 官方端点档 > 窄窗口档、模型档 >
 * 通用档 的优先级取值；未命中行回退保守地板值。budgetedHost 为请求是否
 * 抵达预算宿主（与字节轴同一宿主判定）。
 */
export function resolveImageCountBudget(identity: ProviderImageCountBudgetIdentity, budgetedHost: boolean): number {
  const row = PROVIDER_IMAGE_COUNT_BUDGET_ROWS.find(
    (candidate) =>
      candidate.vendorId === identity.vendorId &&
      (!candidate.oauthProvider || candidate.oauthProvider === identity.oauthProvider) &&
      (!candidate.noOAuthProvider || identity.oauthProvider === undefined) &&
      (!candidate.apiProtocols ||
        (identity.apiProtocol !== undefined && candidate.apiProtocols.includes(identity.apiProtocol))),
  );
  if (!row) return GLOBAL_IMAGE_COUNT_FLOOR;
  // info 官方端点档：仅预算宿主生效；窄窗口模型按版本再降档
  if (budgetedHost && row.officialImageCountBudget !== undefined) {
    if (row.narrowWindowMatch !== undefined && row.narrowWindowMatch(identity.modelId)) {
      return row.officialNarrowWindowImageCountBudget ?? row.officialImageCountBudget;
    }
    return row.officialImageCountBudget;
  }
  // info 模型档：按模型 id 降档，与宿主无关
  if (row.modelTierMatch !== undefined && row.modelTierMatch(identity.modelId)) {
    return row.modelTierImageCountBudget ?? row.imageCountBudget;
  }
  return row.imageCountBudget;
}
