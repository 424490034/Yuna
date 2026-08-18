import type { LnkFiles, ScanSourceId } from '../../../main/utils/nodeServer/types/desktopLnk';

// 桌面来源标识集合（渲染层据此区分桌面快捷方式与开始菜单应用）
const DESKTOP_SOURCES: ReadonlySet<ScanSourceId> = new Set([
  'userDesktop',
  'publicDesktop',
]);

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
