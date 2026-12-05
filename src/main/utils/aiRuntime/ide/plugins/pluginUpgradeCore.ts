/**
 * pluginUpgradeCore — 插件升级判定纯核心（作用域解析 + 版本变更分类 + 预览行 + 自动更新守卫）
 *
 * 预览与真实升级共用同一份作用域解析和版本分类，避免两侧各写一套判定产生分歧。
 * 非语义化标签之间没有已知先后顺序，手动预览一律按升级处理；同版本视为重装。
 * 自动更新另走严格守卫：只允许已声明的语义化升级，降级/同版本/非法版本一律跳过。
 */

/** 安装域 */
export type PluginInstallScope = 'user' | 'project';

/** 版本变更类型 */
export type VersionChange = 'upgrade' | 'reinstall' | 'downgrade';

/** 手动升级预览行的稳定原因 */
export type UpgradePreviewReason =
  | 'upgrade'
  | 'reinstall'
  | 'downgrade'
  | 'invalid-version'
  | 'missing-version'
  | 'untrusted-source';

/** 已安装插件引用（仅升级判定需要的字段） */
export interface InstalledPluginRef {
  /** 安装域 */
  scope: PluginInstallScope;
  /** 已安装版本（未知为 null） */
  version: string | null;
}

/** 升级预览行 */
export interface UpgradePreviewRow {
  /** 安装域 */
  scope: PluginInstallScope;
  /** 当前版本（未知为 null） */
  from: string | null;
  /** 目录版本（未知为 null） */
  to: string | null;
  /** 版本变更类型（任一侧未知时为 null） */
  change: VersionChange | null;
  /** 稳定原因（供渲染层展示与禁用升级） */
  reason: UpgradePreviewReason;
}

/** 作用域解析结果 */
export type UpgradeScopeResolution =
  | { ok: true; scopes: PluginInstallScope[] }
  | { ok: false; error: string };

/** 预览构建结果 */
export type UpgradePreviewResolution =
  | { ok: true; rows: UpgradePreviewRow[] }
  | { ok: false; error: string };

/** 解析语义化版本（非法返回 null） */
function parseSemver(value: string): { core: number[]; pre: string[] } | null {
  const matched = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(value.trim());
  if (!matched) {
    return null;
  }
  return {
    core: [Number(matched[1]), Number(matched[2]), Number(matched[3])],
    pre: matched[4] ? matched[4].split('.') : [],
  };
}

/** 比较预发布标识段（数值段按数值比较，数值段低于字母段） */
function comparePrerelease(left: string[], right: string[]): number {
  // info 无预发布标识的版本高于同核心版本的预发布版本
  if (left.length === 0 && right.length === 0) return 0;
  // info 当前为正式版、目标为预发布版：目标更低
  if (left.length === 0) return -1;
  // info 当前为预发布版、目标为正式版：目标更高
  if (right.length === 0) return 1;
  const size = Math.max(left.length, right.length);
  for (let index = 0; index < size; index += 1) {
    const a = left[index];
    const b = right[index];
    // info 前缀相同时，标识段更多的预发布版本优先级更高
    if (a === undefined) return 1;
    if (b === undefined) return -1;
    const numericA = /^\d+$/.test(a);
    const numericB = /^\d+$/.test(b);
    if (numericA && numericB) {
      const diff = Number(a) - Number(b);
      // info 返回值以「目标版本更高」为正方向
      if (diff !== 0) return diff > 0 ? -1 : 1;
      continue;
    }
    if (numericA !== numericB) {
      // info 数值段优先级低于字母段：当前数值 / 目标字母时目标更高
      return numericA ? 1 : -1;
    }
    if (a !== b) {
      // info 返回值以「目标版本更高」为正方向
      return a > b ? -1 : 1;
    }
  }
  return 0;
}

/**
 * 比较两个版本（语义化版本返回值；无法比较返回 null）。
 * @param from 当前版本
 * @param to 目标版本
 * @returns 正数表示升级、负数表示降级、0 表示相同；非语义化返回 null
 */
export function comparePluginVersions(from: string, to: string): number | null {
  const left = parseSemver(from);
  const right = parseSemver(to);
  if (!left || !right) {
    return null;
  }
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) {
      return right.core[index] > left.core[index] ? 1 : -1;
    }
  }
  return comparePrerelease(left.pre, right.pre);
}

/**
 * 分类一次版本迁移。
 * @param from 当前版本
 * @param to 目标版本
 * @returns 升级 / 降级 / 重装（非语义化不同标签按升级）
 */
export function classifyVersionChange(from: string, to: string): VersionChange {
  if (from.trim() === to.trim()) {
    return 'reinstall';
  }
  const order = comparePluginVersions(from, to);
  if (order === null) {
    return 'upgrade';
  }
  return order > 0 ? 'upgrade' : order < 0 ? 'downgrade' : 'reinstall';
}

/**
 * 解析手动升级预览行的稳定原因。
 *
 * 版本缺失、非法版本与降级优先判定；来源未受信任仅在不阻断版本判定的升级行上体现。
 * 保留 change 字段的既有语义（非语义化不同标签仍为 upgrade），原因字段单独给出可操作结论。
 * @param input 当前版本、目标版本与来源是否可信（缺省可信）
 * @returns 稳定原因
 */
export function resolveUpgradePreviewReason(input: {
  from: string | null;
  to: string | null;
  trustedSource?: boolean;
}): UpgradePreviewReason {
  const from = normalizeVersion(input.from);
  const to = normalizeVersion(input.to);
  if (!from || !to) {
    return 'missing-version';
  }
  if (from === to) {
    return 'reinstall';
  }
  const order = comparePluginVersions(from, to);
  if (order === null) {
    return 'invalid-version';
  }
  if (order < 0) {
    return 'downgrade';
  }
  if (order === 0) {
    return 'reinstall';
  }
  if (input.trustedSource === false) {
    return 'untrusted-source';
  }
  return 'upgrade';
}

/** 自动更新跳过原因（供自动更新路径回传可读原因） */
export type AutoUpdateSkipReason =
  | 'missing-current-version'
  | 'missing-target-version'
  | 'target-version-undeclared'
  | 'invalid-semver'
  | 'downgrade-not-allowed'
  | 'already-up-to-date';

/** 自动更新判定输入 */
export interface AutoUpdateDecisionInput {
  /** 当前安装版本（未知为空） */
  from: string | null | undefined;
  /** 目录目标版本（未知为空） */
  to: string | null | undefined;
  /** 目标版本是否由目录清单或市场条目显式声明 */
  targetDeclared: boolean;
}

/** 自动更新判定结果 */
export type AutoUpdateDecision =
  | { action: 'upgrade'; from: string; to: string }
  | { action: 'skip'; reason: AutoUpdateSkipReason; from: string | null; to: string | null };

/** 归一化版本字符串（空白视为缺失） */
function normalizeVersion(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/**
 * 判定一次自动更新是否允许执行（仅允许严格语义化升级）。
 *
 * 与手动升级预览不同，自动更新必须在无人值守下保证只升不降：
 * 缺失版本、未声明版本、非语义化版本、降级与同版本一律跳过并给出原因。
 * 预发布版本、前导 v 与大小写标识沿用现有语义化版本比较规则。
 * @param input 当前版本、目标版本与目标是否显式声明
 * @returns 升级动作或跳过原因
 */
export function decidePluginAutoUpdate(input: AutoUpdateDecisionInput): AutoUpdateDecision {
  const from = normalizeVersion(input.from);
  const to = normalizeVersion(input.to);
  if (!from) {
    return { action: 'skip', reason: 'missing-current-version', from: null, to };
  }
  if (!to) {
    return { action: 'skip', reason: 'missing-target-version', from, to: null };
  }
  // info 未声明版本不得被自动“升级”为回落值 0.0.0
  if (!input.targetDeclared) {
    return { action: 'skip', reason: 'target-version-undeclared', from, to };
  }
  const order = comparePluginVersions(from, to);
  // info 自动更新不臆测无法比较的标签先后顺序
  if (order === null) {
    return { action: 'skip', reason: 'invalid-semver', from, to };
  }
  if (order < 0) {
    return { action: 'skip', reason: 'downgrade-not-allowed', from, to };
  }
  if (order === 0) {
    return { action: 'skip', reason: 'already-up-to-date', from, to };
  }
  return { action: 'upgrade', from, to };
}

/**
 * 解析本次升级实际作用的安装域。
 * @param input 已安装引用、指定域、是否跨全部域
 * @returns 域列表或错误码
 */
export function resolveUpgradeScopes(input: {
  installs: readonly InstalledPluginRef[];
  scope?: PluginInstallScope;
  across: boolean;
}): UpgradeScopeResolution {
  const installedScopes = new Set(input.installs.map((item) => item.scope));
  if (installedScopes.size === 0) {
    return { ok: false, error: 'plugin-not-installed' };
  }
  if (input.across) {
    const scopes: PluginInstallScope[] = [];
    if (installedScopes.has('project')) scopes.push('project');
    if (installedScopes.has('user')) scopes.push('user');
    return { ok: true, scopes };
  }
  if (input.scope) {
    if (!installedScopes.has(input.scope)) {
      return { ok: false, error: 'scope-not-installed' };
    }
    return { ok: true, scopes: [input.scope] };
  }
  if (installedScopes.size > 1) {
    return { ok: false, error: 'ambiguous-scope-requires-selection' };
  }
  return { ok: true, scopes: [input.installs[0].scope] };
}

/**
 * 构建升级预览行（与真实升级共用作用域解析）。
 * @param input 已安装引用、目录版本、指定域、是否跨全部域
 * @returns 预览行或错误码
 */
export function buildUpgradePreviewRows(input: {
  installs: readonly InstalledPluginRef[];
  catalogVersion: string | null;
  scope?: PluginInstallScope;
  across: boolean;
  /** 目标市场来源是否可信（缺省可信） */
  trustedSource?: boolean;
}): UpgradePreviewResolution {
  const resolved = resolveUpgradeScopes({
    installs: input.installs,
    ...(input.scope ? { scope: input.scope } : {}),
    across: input.across,
  });
  if (!resolved.ok) {
    return resolved;
  }
  const trustedSource = input.trustedSource !== false;
  const rows = resolved.scopes.map((scope): UpgradePreviewRow => {
    const installed = input.installs.find((item) => item.scope === scope);
    const from = installed?.version ?? null;
    const to = input.catalogVersion;
    return {
      scope,
      from,
      to,
      change: from !== null && to !== null ? classifyVersionChange(from, to) : null,
      reason: resolveUpgradePreviewReason({ from, to, trustedSource }),
    };
  });
  return { ok: true, rows };
}
