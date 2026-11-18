// info Linux X11 能力探测：真实探测截图工具、wmctrl 与显示器数量
// info 控件树按设计标记不可用；输入注入未接入时默认拒绝控制

import { buildReadOnlyCapabilities } from '../capabilities';
import type { CommandRunner } from '../commandRunner';
import type { DesktopCapabilities, DesktopPlatform } from '../types';
import { probeLinuxCapture } from './linuxCapture';
import { parseXrandrDisplays } from './linuxParsers';

/** 探测窗口工具 */
async function probeWindowTool(runner: CommandRunner): Promise<'granted' | 'unavailable'> {
  const result = await runner.run('which', ['wmctrl']);
  return result.exitCode === 0 && !result.spawnError ? 'granted' : 'unavailable';
}

/** 探测显示器数量 */
async function probeDisplayCount(runner: CommandRunner): Promise<number> {
  const result = await runner.run('xrandr', ['--query']);
  if (result.exitCode !== 0 || result.spawnError) {
    return 0;
  }
  return parseXrandrDisplays(result.stdout).length;
}

/** 探测 Linux X11 只读能力 */
export async function probeLinuxCapabilities(
  runner: CommandRunner,
  platform: DesktopPlatform,
): Promise<DesktopCapabilities> {
  const hints: string[] = [
    'Linux 输入注入后端未接入：电脑控制默认拒绝，只允许截图与窗口读取。',
    'Linux 控件树依赖 AT-SPI 尚未接入本版本；请使用截图与窗口列表定位，不会返回伪造控件。',
  ];
  const [capturePermission, windowPermission, displayCount] = await Promise.all([
    probeLinuxCapture(runner),
    probeWindowTool(runner),
    probeDisplayCount(runner),
  ]);
  if (capturePermission !== 'granted') {
    hints.push('截图工具不可用：请安装 ImageMagick（import）或 scrot 后重试。');
  }
  if (windowPermission !== 'granted') {
    hints.push('窗口枚举不可用：请安装 wmctrl（X11）后重试。');
  }
  return buildReadOnlyCapabilities({
    backend: 'linux',
    platform,
    capturePermission,
    windowPermission,
    axPermission: 'unsupported',
    displayCount,
    hints,
  });
}
