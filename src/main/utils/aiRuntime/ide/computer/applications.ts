// info 运行中应用聚合：按进程汇总窗口，供电脑控制前确认目标应用

import type { DesktopApplication, DesktopWindow } from './types';

/** 按进程聚合窗口为运行中应用 */
export function groupApplications(
  windows: DesktopWindow[],
): DesktopApplication[] {
  const groups = new Map<number, DesktopApplication>();
  for (const window of windows) {
    if (window.processId <= 0) {
      continue;
    }
    const existing = groups.get(window.processId);
    if (existing) {
      existing.windowIds.push(window.id);
      if (window.title !== '') {
        existing.titles.push(window.title);
      }
      continue;
    }
    groups.set(window.processId, {
      processId: window.processId,
      name: window.processName !== '' ? window.processName : window.className,
      windowIds: [window.id],
      titles: window.title !== '' ? [window.title] : [],
    });
  }
  return Array.from(groups.values()).sort((left, right) =>
    left.name.localeCompare(right.name),
  );
}
