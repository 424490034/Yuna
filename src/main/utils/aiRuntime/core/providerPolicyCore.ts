/**
 * provider 级策略核心：停用原因与登录风险文案的读取、归一化与断言。
 *
 * 口径：
 * - 策略持久化在 IDE 设置快照顶层 providerPolicies 域，按 provider id 归档；
 * - disabledReason 缺省 undefined：未配置时对既有链路零影响；
 * - loginWarning 缺省 undefined：未配置时登录无需额外确认；
 * - 所有消费方统一经本模块断言，返回稳定 code 与可读中文文案。
 */

import { StoreStorageKey } from '../../../consts';
import { getIdeYunaSettingsStore } from '../ide/chat/ideYunaSettingsStore';
import { AiRuntimeError } from './types';

/** 单个 provider 的策略配置 */
export interface ProviderPolicySetting {
  /** 停用原因；非空即视为该 provider 停用 */
  disabledReason?: string;
  /** 登录/授权前必须确认的风险文案；非空即视为需要确认 */
  loginWarning?: string;
}

/** provider 策略表（key 为 provider id） */
export type ProviderPoliciesSettings = Record<string, ProviderPolicySetting>;

/** 停用错误稳定 code */
export const PROVIDER_DISABLED_CODE = 'PROVIDER_DISABLED';

/** 登录风险未确认错误稳定 code */
export const PROVIDER_LOGIN_WARNING_UNCONFIRMED_CODE = 'PROVIDER_LOGIN_WARNING_UNCONFIRMED';

/** provider 已停用错误（携带可读原因与稳定 code/字段） */
export class ProviderDisabledError extends AiRuntimeError {
  /** 停用的 provider id */
  readonly providerId: string;
  /** 停用原因 */
  readonly reason: string;

  constructor(providerId: string | undefined, reason: string) {
    // info 运行期可能缺省 provider 标识，统一以稳定占位展示
    const resolvedProviderId = providerId?.trim() || 'unknown';
    super(PROVIDER_DISABLED_CODE, `Provider「${resolvedProviderId}」已停用：${reason}`);
    this.name = 'ProviderDisabledError';
    this.providerId = resolvedProviderId;
    this.reason = reason;
  }
}

/** 登录风险未确认错误（调用方据此向用户展示风险文案并等待确认） */
export class ProviderLoginWarningRequiredError extends AiRuntimeError {
  /** 待登录的 provider id */
  readonly providerId: string;
  /** 登录风险文案 */
  readonly warning: string;

  constructor(providerId: string, warning: string) {
    super(
      PROVIDER_LOGIN_WARNING_UNCONFIRMED_CODE,
      `Provider「${providerId}」登录需先确认风险：${warning}`,
    );
    this.name = 'ProviderLoginWarningRequiredError';
    this.providerId = providerId;
    this.warning = warning;
  }
}

/** 归一化单个策略条目（仅保留非空字符串字段） */
function normalizeProviderPolicy(raw: unknown): ProviderPolicySetting | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as { disabledReason?: unknown; loginWarning?: unknown };
  const policy: ProviderPolicySetting = {};
  if (typeof record.disabledReason === 'string' && record.disabledReason.trim()) {
    policy.disabledReason = record.disabledReason.trim();
  }
  if (typeof record.loginWarning === 'string' && record.loginWarning.trim()) {
    policy.loginWarning = record.loginWarning.trim();
  }
  return Object.keys(policy).length > 0 ? policy : undefined;
}

/** 归一化策略表（非法形状回退空表，坏条目剔除） */
export function normalizeProviderPolicies(raw: unknown): ProviderPoliciesSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: ProviderPoliciesSettings = {};
  for (const [providerId, value] of Object.entries(raw)) {
    const key = providerId.trim();
    if (!key) {
      continue;
    }
    const policy = normalizeProviderPolicy(value);
    if (policy) {
      out[key] = policy;
    }
  }
  return out;
}

/** 读取策略表（store 不可用或快照缺失时回退空表） */
export function readProviderPolicies(): ProviderPoliciesSettings {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | { providerPolicies?: unknown }
      | undefined;
    return normalizeProviderPolicies(snapshot?.providerPolicies);
  } catch {
    return {};
  }
}

/** 按主 id 与别名顺序查找首个命中的策略 */
export function resolveProviderPolicy(
  providerId: string | undefined,
  aliases: readonly (string | undefined)[] = [],
): ProviderPolicySetting | undefined {
  const policies = readProviderPolicies();
  const candidates = [providerId, ...aliases];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    // info 运行期可能拿到缺省 provider 标识（测试桩、旧配置），非字符串直接跳过
    if (typeof candidate !== 'string') {
      continue;
    }
    const key = candidate.trim();
    if (!key || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const policy = policies[key];
    if (policy) {
      return policy;
    }
  }
  return undefined;
}

/** 判断 provider 是否启用（未配置策略视为启用） */
export function isProviderEnabled(
  providerId: string | undefined,
  aliases: readonly (string | undefined)[] = [],
): boolean {
  return resolveProviderPolicy(providerId, aliases)?.disabledReason === undefined;
}

/** 统一停用断言入口：命中停用原因时抛出 ProviderDisabledError */
export function assertProviderEnabled(
  providerId: string | undefined,
  aliases: readonly (string | undefined)[] = [],
): void {
  const policy = resolveProviderPolicy(providerId, aliases);
  if (policy?.disabledReason) {
    throw new ProviderDisabledError(providerId, policy.disabledReason);
  }
}

/** 读取 provider 的登录风险文案（未配置返回 undefined） */
export function getProviderLoginWarning(
  providerId: string | undefined,
  aliases: readonly (string | undefined)[] = [],
): string | undefined {
  return resolveProviderPolicy(providerId, aliases)?.loginWarning;
}

/** 登录风险确认断言：配置风险且未确认时抛出 ProviderLoginWarningRequiredError */
export function assertProviderLoginConfirmed(input: {
  /** 待登录的 provider id */
  providerId: string;
  /** 别名（如厂商 id、已有账户 id） */
  aliases?: readonly string[];
  /** 用户是否已确认风险 */
  confirmed: boolean;
}): void {
  const warning = getProviderLoginWarning(input.providerId, input.aliases ?? []);
  if (warning && !input.confirmed) {
    throw new ProviderLoginWarningRequiredError(input.providerId, warning);
  }
}
