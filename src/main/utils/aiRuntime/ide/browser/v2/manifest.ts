// info Browser Relay v2 清单契约：side panel 清单校验、版本盖章与旧 popup 迁移提示
// info 本文件只处理清单对象本身，不读写文件，便于安装流程与单测复用

/** side panel 扩展必须具备的权限 */
export const SIDE_PANEL_REQUIRED_PERMISSIONS = [
  'debugger',
  'tabs',
  'storage',
  'scripting',
  'sidePanel',
  'nativeMessaging',
  'alarms',
  'downloads',
] as const;

/** side panel 扩展建议具备的权限 */
export const SIDE_PANEL_OPTIONAL_PERMISSIONS = [
  'tabGroups',
  'unlimitedStorage',
  'notifications',
  'offscreen',
] as const;

/** 清单校验结果 */
export interface RelayManifestValidation {
  /** 清单是否合法 */
  valid: boolean;
  /** 是否包含 side panel 声明 */
  sidePanel: boolean;
  /** 是否为旧 popup 结构 */
  legacyPopup: boolean;
  /** 错误列表 */
  errors: string[];
  /** 警告列表 */
  warnings: string[];
  /** side panel 页面路径 */
  sidePanelPath?: string;
  /** 后台脚本路径 */
  backgroundPath?: string;
  /** 扩展展示名 */
  name?: string;
}

/** 旧 popup 迁移提示 */
export interface LegacyPopupMigrationNotice {
  /** 是否需要提示迁移 */
  required: boolean;
  /** 提示级别 */
  level: 'none' | 'info' | 'warning';
  /** 提示标题 */
  title: string;
  /** 提示说明 */
  message: string;
  /** 迁移步骤 */
  steps: string[];
  /** 旧扩展目录 */
  legacyDir?: string;
  /** 新扩展目录 */
  targetDir?: string;
}

/** 读取对象字段 */
function readRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 读取字符串字段 */
function readString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

/** 读取字符串数组字段 */
function readStringArray(record: Record<string, unknown>, key: string): string[] {
  const value = record[key];
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/** 校验 side panel 扩展清单 */
export function validateRelayManifest(manifest: unknown): RelayManifestValidation {
  const record = readRecord(manifest);
  if (!record) {
    return {
      valid: false,
      sidePanel: false,
      legacyPopup: false,
      errors: ['清单不是合法对象'],
      warnings: [],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  const manifestVersion = record.manifest_version;
  if (manifestVersion !== 3) {
    errors.push('manifest_version 必须为 3');
  }

  const sidePanel = readRecord(record.side_panel);
  const sidePanelPath = sidePanel ? readString(sidePanel, 'default_path') : undefined;
  if (!sidePanel || !sidePanelPath) {
    errors.push('缺少 side_panel.default_path');
  } else if (!sidePanelPath.endsWith('.html')) {
    errors.push('side_panel.default_path 必须指向 HTML 页面');
  }

  const background = readRecord(record.background);
  const backgroundPath = background ? readString(background, 'service_worker') : undefined;
  if (!backgroundPath) {
    errors.push('缺少 background.service_worker');
  }

  const action = readRecord(record.action);
  // info 合并扩展会同时保留 popup 入口与 side_panel，只有「有 popup 且无 side_panel」才是旧弹出式结构
  const hasPopup = Boolean(action && readString(action, 'default_popup')) || Boolean(record.options_ui);
  const legacyPopup = hasPopup && !sidePanelPath;
  if (legacyPopup) {
    errors.push('清单仍是旧 popup 结构，需要迁移到 side panel');
  }

  const permissions = readStringArray(record, 'permissions');
  for (const permission of SIDE_PANEL_REQUIRED_PERMISSIONS) {
    if (!permissions.includes(permission)) {
      errors.push(`缺少必需权限 ${permission}`);
    }
  }
  for (const permission of SIDE_PANEL_OPTIONAL_PERMISSIONS) {
    if (!permissions.includes(permission)) {
      warnings.push(`缺少建议权限 ${permission}`);
    }
  }

  const hostPermissions = readStringArray(record, 'host_permissions');
  if (!hostPermissions.includes('<all_urls>')) {
    warnings.push('缺少 host_permissions <all_urls>，部分页面无法驱动');
  }

  const name = readString(record, 'name');
  if (!name) {
    warnings.push('缺少扩展展示名');
  }

  return {
    valid: errors.length === 0,
    sidePanel: Boolean(sidePanelPath),
    legacyPopup,
    errors,
    warnings,
    ...(sidePanelPath ? { sidePanelPath } : {}),
    ...(backgroundPath ? { backgroundPath } : {}),
    ...(name ? { name } : {}),
  };
}

/** 判断清单是否为旧 popup 结构 */
export function isLegacyPopupManifest(manifest: unknown): boolean {
  const validation = validateRelayManifest(manifest);
  return validation.legacyPopup || (!validation.sidePanel && validation.backgroundPath !== undefined);
}

/** 为清单写入引擎版本展示信息（version_name），保持 version 不变 */
export function stampRelayManifest(manifest: unknown, engineVersion: string): Record<string, unknown> {
  const record = readRecord(manifest);
  if (!record) {
    throw new Error('清单不是合法对象，无法写入版本');
  }
  return { ...record, version_name: engineVersion };
}

/**
 * 构造旧 popup 迁移提示。
 * info 仅当弹出式扩展与侧边栏扩展同时存在时才需要提示：二者会同时连接中继并争用标签控制；
 * info 只有弹出式扩展时属于兼容模式的正常状态，不告警（安装侧边栏作为可选增强）。
 */
export function buildLegacyPopupMigrationNotice(input: {
  legacyPopupInstalled: boolean;
  sidePanelInstalled: boolean;
  legacyDir?: string;
  targetDir?: string;
}): LegacyPopupMigrationNotice {
  const coexisting = input.legacyPopupInstalled && input.sidePanelInstalled;
  if (!coexisting) {
    return {
      required: false,
      level: 'none',
      title: '',
      message: '',
      steps: [],
      ...(input.legacyDir ? { legacyDir: input.legacyDir } : {}),
      ...(input.targetDir ? { targetDir: input.targetDir } : {}),
    };
  }
  return {
    required: true,
    level: 'warning',
    title: '检测到弹出式扩展与侧边栏扩展共存',
    message:
      '两个浏览器扩展会同时连接中继并争用标签控制。请仅保留一个：需要下载接管时保留弹出式扩展，仅需浏览器控制时保留侧边栏扩展。',
    steps: [
      '打开浏览器的扩展管理页。',
      '仅保留一个扩展：需要下载接管时保留弹出式扩展；仅需浏览器控制时移除弹出式扩展，保留侧边栏扩展。',
      '重新加载保留的扩展，并确认连接状态为已连接。',
    ],
    ...(input.legacyDir ? { legacyDir: input.legacyDir } : {}),
    ...(input.targetDir ? { targetDir: input.targetDir } : {}),
  };
}
