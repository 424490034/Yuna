// info 项目层 provider 启停过滤核心
// info 口径：默认关闭；仅项目层/路径作用域显式启用时生效；用户层不参与授权
import { selectMatchingPathScopes } from './settingsScopeMatchCore';
import type { SettingsFileLayers, SettingsPathScope } from './settingsScopeTypes';

/** 项目层过滤开关设置 id */
export const PROJECT_PROVIDER_FILTER_ENABLED_ID = 'models.projectProviderFilterEnabled';
/** 项目层禁用 provider 列表设置 id */
export const PROJECT_DISABLED_PROVIDERS_ID = 'models.projectDisabledProviders';

/** 授权来源层（default 表示未启用） */
export type ProjectProviderFilterProvenance = 'project' | 'path' | 'default';

/** 项目层 provider 过滤结果 */
export interface ProjectProviderFilter {
  /** 是否显式启用（仅项目/路径层可启用） */
  readonly enabled: boolean;
  /** 禁用 provider id（去空白、去重、保序） */
  readonly disabledProviderIds: readonly string[];
  /** 启用授权的来源层（审计用） */
  readonly provenance: ProjectProviderFilterProvenance;
}

/** 解析输入 */
export interface ResolveProjectProviderFilterInput {
  /** 当前工作区设置分层快照 */
  readonly layers: SettingsFileLayers;
  /** 匹配工作目录（用于路径作用域命中） */
  readonly cwd: string;
  /** 平台（路径大小写与分隔符归一） */
  readonly platform: NodeJS.Platform;
}

/** 过滤命中审计记录 */
export interface ProjectProviderFilterAudit {
  /** 审计事件类型 */
  readonly type: 'project-provider-filtered';
  /** 被过滤的 provider id */
  readonly providerId: string;
  /** 授权来源层 */
  readonly provenance: Exclude<ProjectProviderFilterProvenance, 'default'>;
  /** 生效的禁用列表（审计快照） */
  readonly disabledProviderIds: readonly string[];
}

/** 未启用时的空过滤结果（默认行为完全不变） */
export function emptyProjectProviderFilter(): ProjectProviderFilter {
  return { enabled: false, disabledProviderIds: [], provenance: 'default' };
}

/** 归一化 provider id 列表：仅保留非空字符串，按小写去重并保留原写法 */
export function normalizeProviderIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue;
    }
    const id = item.trim();
    if (!id) {
      continue;
    }
    const key = id.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(id);
  }
  return result;
}

/**
 * 读取开关：项目层或任意命中的路径作用域显式为 true 即启用。
 * 路径层不能关闭项目层已启用的过滤（只收紧不放松）；用户层不参与授权。
 */
function readEnabledSwitch(
  input: ResolveProjectProviderFilterInput,
  matches: readonly { scope: SettingsPathScope }[],
): { enabled: boolean; provenance: ProjectProviderFilterProvenance } {
  let pathEnabled = false;
  for (const match of matches) {
    if (match.scope.values[PROJECT_PROVIDER_FILTER_ENABLED_ID] === true) {
      pathEnabled = true;
      break;
    }
  }
  const projectEnabled = input.layers.project[PROJECT_PROVIDER_FILTER_ENABLED_ID] === true;
  if (pathEnabled) {
    return { enabled: true, provenance: 'path' };
  }
  if (projectEnabled) {
    return { enabled: true, provenance: 'project' };
  }
  return { enabled: false, provenance: 'default' };
}

/** 合并项目层与命中的路径作用域禁用列表（路径层只增不减，宁严不宽） */
function collectDisabledIds(
  input: ResolveProjectProviderFilterInput,
  matches: readonly { scope: SettingsPathScope }[],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const append = (raw: unknown): void => {
    for (const id of normalizeProviderIds(raw)) {
      const key = id.toLowerCase();
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      result.push(id);
    }
  };
  append(input.layers.project[PROJECT_DISABLED_PROVIDERS_ID]);
  for (const match of matches) {
    append(match.scope.values[PROJECT_DISABLED_PROVIDERS_ID]);
  }
  return result;
}

/** 解析项目层 provider 过滤：未显式启用时返回空过滤 */
export function resolveProjectProviderFilter(
  input: ResolveProjectProviderFilterInput,
): ProjectProviderFilter {
  const matches = selectMatchingPathScopes({
    scopes: input.layers.scopes,
    cwd: input.cwd,
    platform: input.platform,
  });
  const switchState = readEnabledSwitch(input, matches);
  if (!switchState.enabled) {
    return { enabled: false, disabledProviderIds: [], provenance: switchState.provenance };
  }
  return {
    enabled: true,
    disabledProviderIds: collectDisabledIds(input, matches),
    provenance: switchState.provenance,
  };
}

/** 判断 provider 是否命中禁用列表（主 id 与别名按小写精确匹配） */
export function isProjectProviderDisabled(
  filter: ProjectProviderFilter | undefined,
  providerId: string | undefined,
  aliases: readonly (string | undefined)[] = [],
): boolean {
  if (!filter?.enabled || filter.disabledProviderIds.length === 0) {
    return false;
  }
  const disabled = new Set(filter.disabledProviderIds.map((id) => id.toLowerCase()));
  for (const candidate of [providerId, ...aliases]) {
    if (typeof candidate !== 'string') {
      continue;
    }
    const key = candidate.trim().toLowerCase();
    if (key && disabled.has(key)) {
      return true;
    }
  }
  return false;
}

/** 生成过滤命中审计记录（未命中或未授权返回 null） */
export function buildProjectProviderFilterAudit(
  filter: ProjectProviderFilter | undefined,
  providerId: string,
): ProjectProviderFilterAudit | null {
  if (!filter?.enabled || filter.provenance === 'default') {
    return null;
  }
  if (!isProjectProviderDisabled(filter, providerId)) {
    return null;
  }
  return {
    type: 'project-provider-filtered',
    providerId,
    provenance: filter.provenance,
    disabledProviderIds: filter.disabledProviderIds,
  };
}
