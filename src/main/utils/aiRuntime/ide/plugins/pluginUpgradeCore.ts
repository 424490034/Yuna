/**
 * pluginUpgradeCore — 插件升级判定纯核心（作用域解析 + 版本变更分类 + 预览行）
 *
 * 预览与真实升级共用同一份作用域解析和版本分类，避免两侧各写一套判定产生分歧。
 * 非语义化标签之间没有已知先后顺序，一律按升级处理；同版本视为重装。
 */

/** 安装域 */
export type PluginInstallScope = 'user' | 'project';

/** 版本变更类型 */
export type VersionChange = 'upgrade' | 'reinstall' | 'downgrade';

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
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;
  const size = Math.max(left.length, right.length);
  for (let index = 0; index < size; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const numericA = /^\d+$/.test(a);
    const numericB = /^\d+$/.test(b);
    if (numericA && numericB) {
      const diff = Number(a) - Number(b);
      // info 返回值以「目标版本更高」为正方向
      if (diff !== 0) return diff > 0 ? -1 : 1;
      continue;
    }
    if (numericA !== numericB) {
      return numericA ? -1 : 1;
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
}): UpgradePreviewResolution {
  const resolved = resolveUpgradeScopes({
    installs: input.installs,
    ...(input.scope ? { scope: input.scope } : {}),
    across: input.across,
  });
  if (!resolved.ok) {
    return resolved;
  }
  const rows = resolved.scopes.map((scope): UpgradePreviewRow => {
    const installed = input.installs.find((item) => item.scope === scope);
    const from = installed?.version ?? null;
    const to = input.catalogVersion;
    return {
      scope,
      from,
      to,
      change: from !== null && to !== null ? classifyVersionChange(from, to) : null,
    };
  });
  return { ok: true, rows };
}
