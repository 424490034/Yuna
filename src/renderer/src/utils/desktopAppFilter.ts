import type { LnkFiles, ScanSourceId } from '../../../main/utils/nodeServer/types/desktopLnk';

// 桌面来源标识集合（渲染层据此区分桌面快捷方式与开始菜单应用）
const DESKTOP_SOURCES: ReadonlySet<ScanSourceId> = new Set([
  'userDesktop',
  'publicDesktop',
]);

// 目标 exe 位于这些路径前缀下视为系统自带应用（排除项）
const SYSTEM_TARGET_PREFIXES = [
  'c:\\windows\\',
  'c:\\program files\\windowsapps\\',
];

// 判断 .lnk 是否位于桌面目录（用户桌面 + 公共桌面，文件上一级目录名为 Desktop）
// 作为旧缓存无 source 字段时的路径兜底判断
export const isDesktopShortcut = (lnkPath: string): boolean => {
  const normalized = lnkPath.replace(/\//g, '\\').replace(/\\+$/, '');
  const segments = normalized.split('\\');
  const parentSegment = segments[segments.length - 2] ?? '';
  return parentSegment.toLowerCase() === 'desktop';
};

// 判断应用是否为桌面快捷方式：主进程记录的 source 为权威依据（lnk 路径不可靠），
// 仅当旧缓存缺失 source 时才按 lnkPath 路径兜底
export const isDesktopLnk = (item: LnkFiles): boolean => {
  if (item.source) return DESKTOP_SOURCES.has(item.source);
  return isDesktopShortcut(item.lnkPath);
};

// 判断目标 exe 是否位于系统路径（C:\Windows、C:\Program Files\WindowsApps）
export const isSystemTargetPath = (targetPath: string): boolean => {
  const normalized = targetPath.replace(/\//g, '\\').toLowerCase();
  return SYSTEM_TARGET_PREFIXES.some((prefix) => normalized.startsWith(prefix));
};

// 过滤桌面应用列表：保留桌面 .lnk 快捷方式 + 目标非系统路径的用户安装应用
export const filterUserInstalledApps = (lnkFiles: LnkFiles[]): LnkFiles[] =>
  lnkFiles.filter((item) => {
    // 桌面 .lnk 快捷方式始终保留（无论目标是否系统应用）
    if (isDesktopLnk(item)) return true;
    // 开始菜单应用：目标解析失败（空）或位于系统路径则剔除
    if (!item.targetPath) return false;
    return !isSystemTargetPath(item.targetPath);
  });