import {
  hostPermissionRisk,
  type HostPermissionRisk,
} from './external/hostPermissions';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginManifest,
} from './manifestTypes';
import type {
  PluginConsentSnapshot,
  PluginGrantsMap,
  PluginPermissionDiff,
} from './permissionTypes';

/** 风险等级排序 */
const RISK_RANK: Record<HostPermissionRisk, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

/** 生成信任面快照 */
export const buildConsentSnapshot = (
  manifest: DownloadPluginManifest,
): PluginConsentSnapshot => {
  const hostPermissions = [...(manifest.hostPermissions ?? [])].sort();
  return {
    permissions: [...manifest.permissions].sort(),
    optionalPermissions: [...(manifest.optionalPermissions ?? [])].sort(),
    hooks: [...manifest.hooks].sort(),
    commands: (manifest.commands ?? []).map((command) => command.id).sort(),
    scriptEntry: manifest.main ?? null,
    hostPermissions,
    hostPermissionRisk: hostPermissionRisk(hostPermissions),
  };
};

/** 计算新增项 */
const addedItems = (
  previous: ReadonlyArray<string>,
  next: ReadonlyArray<string>,
): string[] => {
  const known = new Set(previous);
  return next.filter((item) => !known.has(item));
};

/** 比较信任面差异 */
export const diffConsentSnapshots = (
  previous: PluginConsentSnapshot | null,
  next: PluginConsentSnapshot,
): PluginPermissionDiff => {
  const base: PluginConsentSnapshot = previous ?? {
    permissions: [],
    optionalPermissions: [],
    hooks: [],
    commands: [],
    scriptEntry: null,
    hostPermissions: [],
    hostPermissionRisk: 'low',
  };
  const previousHostPermissions = base.hostPermissions ?? [];
  const previousRisk = base.hostPermissionRisk ?? 'low';
  const nextRisk = next.hostPermissionRisk ?? 'low';
  const previousSet = new Set(previousHostPermissions);
  const nextSet = new Set(next.hostPermissions ?? []);
  return {
    permissionsAdded: addedItems(base.permissions, next.permissions),
    optionalPermissionsAdded: addedItems(
      base.optionalPermissions,
      next.optionalPermissions,
    ),
    commandsAdded: addedItems(base.commands, next.commands),
    hooksAdded: addedItems(base.hooks, next.hooks),
    scriptEntryChanged:
      base.scriptEntry === next.scriptEntry
        ? null
        : { from: base.scriptEntry, to: next.scriptEntry },
    hostPermissionsAdded: (next.hostPermissions ?? []).filter(
      (item) => !previousSet.has(item),
    ),
    hostPermissionsRemoved: previousHostPermissions.filter(
      (item) => !nextSet.has(item),
    ),
    hostPermissionRiskChanged: { from: previousRisk, to: nextRisk },
  };
};

/** 判断差异是否需要二次确认 */
export const requiresPermissionConfirmation = (
  diff: PluginPermissionDiff,
): boolean =>
  diff.permissionsAdded.length > 0 ||
  diff.optionalPermissionsAdded.length > 0 ||
  diff.commandsAdded.length > 0 ||
  diff.hooksAdded.length > 0 ||
  diff.scriptEntryChanged !== null ||
  diff.hostPermissionsAdded.length > 0 ||
  RISK_RANK[diff.hostPermissionRiskChanged.to] >
    RISK_RANK[diff.hostPermissionRiskChanged.from];

/** 生成默认拒绝的可选权限授予记录 */
export const createDefaultGrants = (
  manifest: DownloadPluginManifest,
): PluginGrantsMap => {
  const grants: PluginGrantsMap = {};
  (manifest.optionalPermissions ?? []).forEach((permission) => {
    grants[permission] = 'denied';
  });
  return grants;
};

/** 过滤并补全授予记录，移除已不存在的可选权限 */
export const pruneGrants = (
  manifest: DownloadPluginManifest,
  grants: PluginGrantsMap | undefined,
): PluginGrantsMap => {
  const next = createDefaultGrants(manifest);
  const optional = new Set<string>(manifest.optionalPermissions ?? []);
  Object.entries(grants ?? {}).forEach(([permission, state]) => {
    if (optional.has(permission)) {
      next[permission] = state;
    }
  });
  return next;
};

/** 校验授予补丁仅包含可选权限 */
export const assertGrantPatch = (
  manifest: DownloadPluginManifest,
  patch: PluginGrantsMap,
): void => {
  const optional = new Set<string>(manifest.optionalPermissions ?? []);
  Object.keys(patch).forEach((permission) => {
    if (!optional.has(permission)) {
      throw new Error(`不是可选权限：${permission}`);
    }
  });
};

/** 合并旧授予记录与新补丁，更新时保留用户拒绝记录 */
export const mergeGrants = (
  manifest: DownloadPluginManifest,
  previous: PluginGrantsMap | undefined,
  patch?: PluginGrantsMap,
): PluginGrantsMap => {
  const next = pruneGrants(manifest, previous);
  if (patch) {
    assertGrantPatch(manifest, patch);
    Object.entries(patch).forEach(([permission, state]) => {
      next[permission] = state;
    });
  }
  return next;
};

/**
 * 判断内置插件是否自动获得该可选权限
 * 高风险能力必须由内置清单声明为必需权限
 * @param permission 能力名称
 * @returns 是否自动授予
 */
export const isBuiltinAutoGranted = (permission: string): boolean =>
  permission !== 'ffmpeg';

/** 计算实际生效权限，可选权限默认拒绝 */
export const effectivePermissions = (
  manifest: DownloadPluginManifest,
  grants: PluginGrantsMap | undefined,
): DownloadPluginCapabilityName[] => {
  const optional = manifest.optionalPermissions ?? [];
  if (manifest.builtin || optional.length === 0) {
    return [
      ...manifest.permissions,
      ...optional.filter((permission) => isBuiltinAutoGranted(permission)),
    ];
  }
  const granted = optional.filter(
    (permission) => grants?.[permission] === 'granted',
  );
  return [...manifest.permissions, ...granted];
};
