// info 显示器读取：执行真实枚举脚本并校验结果，未检测到显示器时明确报错

import { parseDisplays } from './coordinates';
import { DesktopError } from './errors';
import { parsePowerShellJson, type PowerShellRunner } from './powershell';
import { DISPLAYS_SCRIPT, type RawDisplayProbe } from './scripts/displays';
import type { DesktopDisplay } from './types';

/** 显示器枚举超时（毫秒） */
export const DISPLAYS_TIMEOUT_MS = 10_000;

/** 显示枚举脚本返回结构 */
interface DisplaysScriptResult {
  ok?: boolean;
  displays?: RawDisplayProbe[];
  message?: string;
}

/** 读取全部显示器 */
export async function listDisplays(
  runner: PowerShellRunner,
): Promise<DesktopDisplay[]> {
  const result = await runner.run(DISPLAYS_SCRIPT, DISPLAYS_TIMEOUT_MS);
  const parsed = parsePowerShellJson<DisplaysScriptResult>(result);
  if (parsed.ok === false) {
    throw new DesktopError(
      'PROBE_FAILED',
      parsed.message ?? '显示器枚举失败',
      '请确认当前会话已连接显示器并处于交互式桌面。',
    );
  }
  const displays = parseDisplays(parsed.displays);
  if (displays.length === 0) {
    throw new DesktopError(
      'DISPLAY_NOT_FOUND',
      '未检测到可用显示器',
      '请确认当前会话已连接物理或虚拟显示器。',
    );
  }
  return displays;
}
