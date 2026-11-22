// info 窗口读取：解析真实窗口枚举结果，按显示器归属并提供显式选择
// info 显式选择显示器时不会回退到其他显示器，避免跨屏误用

import { defaultDisplay, findDisplayForRect, resolveDisplay } from './coordinates';
import { DesktopError } from './errors';
import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import { WINDOWS_SCRIPT, type RawWindowProbe } from './scripts/windows';
import type { DesktopDisplay, DesktopWindow } from './types';
import { applyWindowCoverage } from './windowCoverage';

export type { RawWindowProbe } from './scripts/windows';

/** 窗口枚举超时（毫秒） */
export const WINDOWS_TIMEOUT_MS = 15_000;

/** 窗口枚举脚本返回结构 */
interface WindowsScriptResult {
  ok?: boolean;
  windows?: RawWindowProbe[];
  message?: string;
}

/** 读取有限整数 */
function finiteInt(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

/** 把原始窗口映射为带显示器归属的窗口列表 */
export function mapWindows(
  raw: RawWindowProbe[],
  displays: DesktopDisplay[],
  displayId?: string,
): DesktopWindow[] {
  const target = displayId ? resolveDisplay(displays, displayId) : null;
  const fallback = defaultDisplay(displays);
  const windows: DesktopWindow[] = [];
  for (const item of raw) {
    if (!item) {
      continue;
    }
    const handle = finiteInt(item.handle);
    if (handle === 0) {
      continue;
    }
    const bounds = {
      x: finiteInt(item.x),
      y: finiteInt(item.y),
      width: finiteInt(item.width),
      height: finiteInt(item.height),
    };
    const owner = findDisplayForRect(displays, bounds);
    if (target && owner?.id !== target.id) {
      continue;
    }
    const display = target ?? owner ?? fallback;
    windows.push({
      id: String(handle),
      handle,
      displayId: display.id,
      title: typeof item.title === 'string' ? item.title : '',
      className: typeof item.className === 'string' ? item.className : '',
      processId: finiteInt(item.processId),
      processName:
        typeof item.processName === 'string' ? item.processName : '',
      processPath:
        typeof item.processPath === 'string' && item.processPath !== ''
          ? item.processPath
          : null,
      bounds,
      minimized: item.minimized === true,
      active: item.active === true,
      onScreen: item.minimized === true ? false : true,
    });
  }
  return applyWindowCoverage(windows);
}

/** 真实读取窗口列表 */
export async function listWindows(
  runner: PowerShellRunner,
  displays: DesktopDisplay[],
  displayId?: string,
): Promise<DesktopWindow[]> {
  const result = await runner.run(WINDOWS_SCRIPT, WINDOWS_TIMEOUT_MS);
  const parsed = parsePowerShellJson<WindowsScriptResult>(result);
  if (parsed.ok === false) {
    throw new DesktopError(
      'PROBE_FAILED',
      parsed.message ?? '窗口枚举失败',
      '请确认当前会话处于活动的交互式桌面，且未锁定。',
    );
  }
  return mapWindows(parsed.windows ?? [], displays, displayId);
}
