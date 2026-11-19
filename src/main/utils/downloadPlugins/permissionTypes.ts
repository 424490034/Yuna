import type { HostPermissionRisk } from './external/hostPermissions';
import type { DownloadPluginManifest } from './manifestTypes';

/** 权限授予状态 */
export type PluginGrantState = 'granted' | 'denied';

/** 可选权限授予记录 */
export type PluginGrantsMap = Record<string, PluginGrantState>;

/** 插件信任面快照 */
export interface PluginConsentSnapshot {
  /** 必需权限 */
  permissions: string[];
  /** 可选权限 */
  optionalPermissions: string[];
  /** 声明的钩子 */
  hooks: string[];
  /** 声明的命令 */
  commands: string[];
  /** 脚本入口 */
  scriptEntry: string | null;
  /** 网络作用域 */
  hostPermissions: string[];
  /** 网络作用域风险等级 */
  hostPermissionRisk: HostPermissionRisk;
}

/** 插件信任面差异 */
export interface PluginPermissionDiff {
  /** 新增必需权限 */
  permissionsAdded: string[];
  /** 新增可选权限 */
  optionalPermissionsAdded: string[];
  /** 新增命令 */
  commandsAdded: string[];
  /** 新增钩子 */
  hooksAdded: string[];
  /** 脚本入口变更 */
  scriptEntryChanged: { from: string | null; to: string | null } | null;
  /** 新增网络作用域 */
  hostPermissionsAdded: string[];
  /** 移除的网络作用域 */
  hostPermissionsRemoved: string[];
  /** 网络作用域风险等级变化 */
  hostPermissionRiskChanged: {
    from: HostPermissionRisk;
    to: HostPermissionRisk;
  };
}

/** 权限确认预览 */
export interface PluginConsentPreview {
  /** 插件清单摘要 */
  manifest: Pick<
    DownloadPluginManifest,
    'id' | 'name' | 'version' | 'description' | 'author'
  >;
  /** 本次变更 */
  diff: PluginPermissionDiff;
  /** 更新后的授予记录 */
  grants: PluginGrantsMap;
  /** 是否需要二次确认 */
  requiresConfirmation: boolean;
}
