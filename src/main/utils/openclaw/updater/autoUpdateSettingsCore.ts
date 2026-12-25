/**
 * 自动更新设置解析与启动策略（纯逻辑）：设置面板写入 autoUpdate 域，主进程按同一约定消费。
 */

/** 自动更新设置 */
export interface AutoUpdateSettings {
  /** 是否在启动时自动检查更新 */
  enabled: boolean;
  /** 是否允许差分下载 */
  allowDifferential: boolean;
}

/** 默认自动更新设置：未保存过设置时启用启动检查并允许差分下载 */
export const DEFAULT_AUTO_UPDATE_SETTINGS: AutoUpdateSettings = {
  enabled: true,
  allowDifferential: true,
};

/** 检查更新读取的 GitHub 仓库（与打包配置中的发布仓库解耦） */
export const AUTO_UPDATE_GITHUB_REPO = {
  owner: '424490034',
  repo: 'Yuna',
} as const;

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从 IDE 设置快照解析自动更新设置（缺省或非法结构回落默认，仅显式 false 关闭） */
export function parseAutoUpdateSettings(snapshot: unknown): AutoUpdateSettings {
  if (!isRecord(snapshot)) {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
  const autoUpdate = snapshot.autoUpdate;
  if (!isRecord(autoUpdate)) {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
  return {
    enabled: autoUpdate.enabled !== false,
    allowDifferential: autoUpdate.allowDifferential !== false,
  };
}

/** 是否应执行启动时自动检查（仅已打包环境且启用自动更新时执行） */
export function shouldRunStartupAutoCheck(input: {
  settings: AutoUpdateSettings;
  isPackaged: boolean;
}): boolean {
  return input.isPackaged && input.settings.enabled;
}

/** 将设置映射为 electron-updater 的差分禁用标记（关闭允许差分即禁用差分下载） */
export function resolveDisableDifferentialDownload(settings: AutoUpdateSettings): boolean {
  return !settings.allowDifferential;
}
