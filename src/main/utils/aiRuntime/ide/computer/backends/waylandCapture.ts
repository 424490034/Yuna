// info Wayland 截图：使用 grim 真实捕获区域或输出，并读取 PNG 真实像素尺寸
// info grim 不可用时明确拒绝，门户 PipeWire 截图需原生消费端，不返回伪造图片

import { promises as fs } from 'node:fs';

import { commandFailure, isMissingCommand, type CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import { readPngSize } from '../pngSize';
import type { DesktopRect } from '../types';

/** grim 截图选择器 */
export interface GrimSelector {
  /** 绝对逻辑坐标区域，null 表示整屏 */
  region: DesktopRect | null;
  /** 目标输出名，null 表示由合成器决定 */
  displayId: string | null;
}

/** grim 不可用提示 */
const GRIM_HINT =
  '请安装 grim（wlroots 合成器），或启用 xdg-desktop-portal 并配置 YUNA_WAYLAND_PIPEWIRE_NODE 使用原生 PipeWire 消费端；不会伪造截图。';

/** 构造 grim 参数 */
export function buildGrimArgs(selector: GrimSelector, outputPath: string): string[] {
  if (selector.region) {
    const { x, y, width, height } = selector.region;
    return ['-g', `${x},${y} ${width}x${height}`, outputPath];
  }
  if (selector.displayId) {
    return ['-o', selector.displayId, outputPath];
  }
  return [outputPath];
}

/** 执行 grim 截图并读取真实像素尺寸 */
export async function runWaylandCapture(
  runner: CommandRunner,
  selector: GrimSelector,
  outputPath: string,
): Promise<{ width: number; height: number }> {
  const result = await runner.run('grim', buildGrimArgs(selector, outputPath));
  if (isMissingCommand(result)) {
    throw new DesktopError('UNSUPPORTED_PLATFORM', 'Wayland 截图需要 grim', GRIM_HINT);
  }
  if (result.exitCode !== 0 || result.spawnError) {
    throw commandFailure(result, 'grim 截图失败', GRIM_HINT);
  }
  const buffer = await fs.readFile(outputPath);
  const size = readPngSize(buffer);
  if (!size) {
    throw new DesktopError(
      'CAPTURE_FAILED',
      'grim 输出不是有效 PNG',
      '请确认 grim 版本支持当前合成器，并重新截图。',
    );
  }
  return size;
}
