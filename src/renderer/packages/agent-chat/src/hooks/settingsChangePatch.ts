/**
 * 设置变更补丁应用：接收主进程单条广播（域集合 + 版本 + 补丁），本地合并回显。
 * 版本乱序丢弃、版本跳号/缺补丁走全量回退，兼容旧版仅 path 的广播载荷。
 */

/** 主进程设置变更广播载荷（旧版仅 path，新版携带域集合/版本/补丁/窗口集合） */
export type SettingsChangePayload = {
  /** 旧版单域路径（兼容字段） */
  path?: string;
  /** 本次变更域集合 */
  domains?: string[];
  /** 写入后的全量版本号（缺省视为旧版广播） */
  version?: number;
  /** 各设置域版本快照 */
  versions?: Record<string, number>;
  /** 本次写入的设置补丁（仅含变更域） */
  patch?: Record<string, unknown>;
  /** 广播目标窗口集合 */
  winIds?: string[];
  /** 触发写入的窗口 id */
  originWinId?: string;
  /** 写入作用域 */
  scope?: 'global' | 'workspace';
};

/** 补丁应用结果：本地合并 / 全量回退 / 跳过 */
export type SettingsChangeApplyResult =
  | { mode: 'patch'; settings: Record<string, unknown>; version: number }
  | { mode: 'full'; reason: 'legacy' | 'missing-patch' | 'version-gap' }
  | { mode: 'skip'; reason: 'stale' | 'no-domain' };

/** 判定是否为普通对象（排除数组与 null） */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** 归一广播载荷中的变更域集合（兼容旧版 path 字段） */
export function readSettingsChangeDomains(payload: SettingsChangePayload | null | undefined): string[] {
  if (!payload) {
    return [];
  }
  const domains = Array.isArray(payload.domains)
    ? payload.domains.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : [];
  if (domains.length > 0) {
    return domains;
  }
  const path = typeof payload.path === 'string' ? payload.path.trim() : '';
  if (!path) {
    return [];
  }
  return [path.split('.')[0]].filter((item) => item.length > 0);
}

/** 判定变更域是否命中当前消费方关注的域集合（关注列表为空表示全部关注） */
export function isSettingsDomainWanted(
  domains: readonly string[],
  wanted?: readonly string[],
): boolean {
  if (!wanted || wanted.length === 0) {
    return true;
  }
  return domains.some((domain) => wanted.includes(domain));
}

/** 二级合并设置域：对象域逐子键合并，标量/数组直接替换（与主进程写入合并同语义） */
export function mergeSettingsDomains(
  current: Record<string, unknown> | null | undefined,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(current ?? {}) };
  for (const [key, value] of Object.entries(patch)) {
    const oldValue = next[key];
    if (isPlainRecord(value) && isPlainRecord(oldValue)) {
      next[key] = { ...oldValue, ...value };
    } else {
      next[key] = value;
    }
  }
  return next;
}

/**
 * 应用一条设置变更广播：
 * 1) 旧版无版本/无补丁 → 全量回退；
 * 2) 版本不大于本地 → 跳过（乱序/重复）；
 * 3) 版本跳号 → 全量回退（可能漏补丁或外部写入）；
 * 4) 其余按变更域本地合并补丁。
 */
export function applySettingsChangePatch(args: {
  current: Record<string, unknown> | null | undefined;
  payload: SettingsChangePayload | null | undefined;
  lastVersion: number | null;
  wantedDomains?: readonly string[];
}): SettingsChangeApplyResult {
  const { current, payload, lastVersion, wantedDomains } = args;
  const domains = readSettingsChangeDomains(payload);
  // info 旧版空 path（多域全量广播）没有可筛选域，按旧版语义全量回退
  if (domains.length > 0 && !isSettingsDomainWanted(domains, wantedDomains)) {
    return { mode: 'skip', reason: 'no-domain' };
  }
  const version = payload?.version;
  const patch = payload?.patch;
  if (typeof version !== 'number' || !Number.isFinite(version) || !isPlainRecord(patch)) {
    return { mode: 'full', reason: 'legacy' };
  }
  if (lastVersion !== null && version <= lastVersion) {
    return { mode: 'skip', reason: 'stale' };
  }
  if (lastVersion !== null && version > lastVersion + 1) {
    return { mode: 'full', reason: 'version-gap' };
  }
  const scopedPatch: Record<string, unknown> = {};
  for (const domain of domains) {
    if (Object.prototype.hasOwnProperty.call(patch, domain)) {
      scopedPatch[domain] = patch[domain];
    }
  }
  return {
    mode: 'patch',
    settings: mergeSettingsDomains(current, scopedPatch),
    version,
  };
}
