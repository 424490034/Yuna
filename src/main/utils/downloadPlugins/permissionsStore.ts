import type {
  DownloadPluginCapabilityName,
  DownloadPluginManifest,
} from './manifestTypes';
import type { PluginGrantsMap } from './permissionTypes';
import {
  assertGrantPatch,
  effectivePermissions,
  isBuiltinAutoGranted,
  mergeGrants,
  pruneGrants,
} from './permissions';
import {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
  type ExternalPluginRecordStore,
} from './external/recordStore';

/** 插件权限状态 */
export interface DownloadPluginPermissionState {
  /** 插件标识 */
  id: string;
  /** 必需权限 */
  permissions: string[];
  /** 可选权限 */
  optionalPermissions: string[];
  /** 可选权限授予记录 */
  grants: PluginGrantsMap;
}

/** 解析权限存储 */
const resolveStore = (options: {
  baseDir?: string;
  store?: ExternalPluginRecordStore;
}): ExternalPluginRecordStore =>
  options.store ??
  createExternalPluginRecordStore(
    options.baseDir ?? resolveExternalPluginBaseDir(),
  );

/** 读取插件权限状态 */
export const readPluginPermissions = (
  manifest: DownloadPluginManifest,
  options: { baseDir?: string; store?: ExternalPluginRecordStore } = {},
): DownloadPluginPermissionState => {
  const store = resolveStore(options);
  const record = store.load().plugins[manifest.id];
  return {
    id: manifest.id,
    permissions: [...manifest.permissions],
    optionalPermissions: [...(manifest.optionalPermissions ?? [])],
    grants: pruneGrants(manifest, record?.grants),
  };
};

/** 更新可选权限授予记录 */
export const updatePluginPermissions = (
  manifest: DownloadPluginManifest,
  patch: PluginGrantsMap,
  options: { baseDir?: string; store?: ExternalPluginRecordStore; now?: () => number } = {},
): DownloadPluginPermissionState => {
  if (manifest.builtin) {
    throw new Error(`内置插件不需要授权：${manifest.id}`);
  }
  assertGrantPatch(manifest, patch);
  const store = resolveStore(options);
  const state = store.load();
  const record = state.plugins[manifest.id];
  if (!record) {
    throw new Error(`插件未安装：${manifest.id}`);
  }
  const grants = mergeGrants(manifest, record.grants, patch);
  store.save({
    ...state,
    plugins: {
      ...state.plugins,
      [manifest.id]: {
        ...record,
        grants,
        updatedAt: (options.now ?? Date.now)(),
      },
    },
  });
  return {
    id: manifest.id,
    permissions: [...manifest.permissions],
    optionalPermissions: [...(manifest.optionalPermissions ?? [])],
    grants,
  };
};

/** 创建运行时权限解析器，默认拒绝未授予的可选权限 */
export const createPluginPermissionResolver = (
  options: { baseDir?: string; store?: ExternalPluginRecordStore } = {},
): ((
  pluginId: string,
  manifest: DownloadPluginManifest,
) => DownloadPluginCapabilityName[]) => {
  const store = resolveStore(options);
  return (pluginId, manifest) => {
    if (manifest.builtin) {
      return [
        ...manifest.permissions,
        ...(manifest.optionalPermissions ?? []).filter((permission) =>
          isBuiltinAutoGranted(permission),
        ),
      ];
    }
    const record = store.load().plugins[pluginId];
    return effectivePermissions(manifest, record?.grants);
  };
};
