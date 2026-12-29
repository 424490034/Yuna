/**
 * dshAppCastCopyOverrides — 官方 appCast 语言包的宿主机文案覆盖。
 *
 * Windows 上 Windows Graphics Capture 对管理员窗口或系统保护窗口会返回
 * E_ACCESSDENIED，官方把该错误归为 permission-denied 并映射成 macOS 语义的
 * screen-recording-required，界面因此提示「需要允许录制屏幕」并给出在 Windows
 * 上不存在的权限入口。宿主在 Windows 覆盖失败说明与入口文案，避免误导；
 * 其它平台与其余键保持官方原文。
 */

/** 宿主平台分类 */
export type DshHostPlatformKind = 'win32' | 'darwin' | 'other';

/** Windows 下的 appCast 文案覆盖（zh/en 为宿主主语言，其余语言沿用官方原文） */
const WINDOWS_APP_CAST_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  zh: {
    failureScreenRecordingRequired: 'Windows 拒绝捕获此窗口，无法显示预览（常见于以管理员身份运行或受系统保护的窗口）',
    openPermissions: '查看电脑操作设置',
  },
  en: {
    failureScreenRecordingRequired: 'Windows blocked capture of this window, so the preview cannot be shown (this commonly happens with administrator or system-protected windows)',
    openPermissions: 'Computer Use settings',
  },
};

/**
 * 解析当前渲染进程的宿主平台分类
 *
 * @returns 'win32' | 'darwin' | 'other'
 */
export function resolveDshHostPlatformKind(): DshHostPlatformKind {
  if (typeof navigator !== 'undefined' && typeof navigator.platform === 'string' && navigator.platform) {
    if (/win/i.test(navigator.platform)) {
      return 'win32';
    }
    if (/mac/i.test(navigator.platform)) {
      return 'darwin';
    }
  }
  if (typeof process !== 'undefined' && typeof process.platform === 'string') {
    if (process.platform === 'win32') {
      return 'win32';
    }
    if (process.platform === 'darwin') {
      return 'darwin';
    }
  }
  return 'other';
}

/**
 * 覆写官方 appCast 语言包中在 Windows 上不准确的失败说明与权限入口文案
 *
 * @param namespace 语言包命名空间
 * @param dicts 官方注册的语言字典（语言码 → 文案表）
 * @param platform 宿主平台（缺省取当前运行时）
 * @returns 覆写后的语言字典；非 Windows 或无需覆写时原样返回入参
 */
export function applyDshAppCastLocaleOverrides(
  namespace: string,
  dicts: Record<string, Record<string, string>>,
  platform: DshHostPlatformKind = resolveDshHostPlatformKind(),
): Record<string, Record<string, string>> {
  if (namespace !== 'appCast' || platform !== 'win32' || !dicts || typeof dicts !== 'object') {
    return dicts;
  }
  /** 是否命中任一需要覆写的语言 */
  let changed = false;
  /** 覆写后的语言字典副本（仅在命中时写入新对象） */
  const next: Record<string, Record<string, string>> = {};
  for (const [locale, dict] of Object.entries(dicts)) {
    const overrides = WINDOWS_APP_CAST_OVERRIDES[locale];
    if (!overrides || !dict || typeof dict !== 'object') {
      next[locale] = dict;
      continue;
    }
    /** 该语言是否发生实际替换 */
    let localeChanged = false;
    const copy: Record<string, string> = { ...dict };
    for (const [key, replacement] of Object.entries(overrides)) {
      if (typeof dict[key] === 'string' && dict[key] !== replacement) {
        copy[key] = replacement;
        localeChanged = true;
      }
    }
    next[locale] = localeChanged ? copy : dict;
    changed = changed || localeChanged;
  }
  return changed ? next : dicts;
}
