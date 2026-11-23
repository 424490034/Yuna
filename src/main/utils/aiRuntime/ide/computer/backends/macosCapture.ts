// info macOS 截图与权限探测：screencapture 区域截图、PNG 真实像素尺寸与系统脚本探测
// info 权限被拒绝或工具不可用时如实返回状态，不伪造截图

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commandFailure, type CommandRunner } from '../commandRunner';
import { DesktopError } from '../errors';
import { readPngSize } from '../pngSize';
import { MAC_AX_PROBE_OSA, MAC_INPUT_PROBE_OSA } from '../scripts/macos';

/** 截图点位矩形（系统点坐标） */
export interface MacCaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 执行截图并读取真实像素尺寸 */
export async function captureMacImage(
  runner: CommandRunner,
  rect: MacCaptureRect,
  outputPath: string,
): Promise<{ width: number; height: number }> {
  const area = [rect.x, rect.y, rect.width, rect.height].join(',');
  const result = await runner.run('screencapture', ['-x', '-R', area, outputPath]);
  if (result.exitCode !== 0 || result.spawnError) {
    throw commandFailure(
      result,
      'macOS 截图失败',
      '请授予屏幕录制权限，并确认当前显示器已唤醒。',
    );
  }
  const buffer = await fs.readFile(outputPath);
  const size = readPngSize(buffer);
  if (!size) {
    throw new DesktopError(
      'CAPTURE_FAILED',
      '截图文件不是有效 PNG',
      '请确认屏幕录制权限已授予，并重新截图。',
    );
  }
  return size;
}

/** 探测截图权限 */
export async function probeMacCapture(
  runner: CommandRunner,
): Promise<'granted' | 'denied' | 'unavailable'> {
  const path = join(tmpdir(), `yuna-capture-probe-${randomUUID()}.png`);
  const result = await runner.run('screencapture', ['-x', '-R', '0,0,16,16', path]);
  await fs.unlink(path).catch(() => undefined);
  if (result.spawnError) {
    return 'unavailable';
  }
  return result.exitCode === 0 ? 'granted' : 'denied';
}

/** 探测辅助功能权限 */
export async function probeMacAx(
  runner: CommandRunner,
): Promise<'granted' | 'denied' | 'unavailable'> {
  const result = await runner.run('osascript', ['-e', MAC_AX_PROBE_OSA]);
  if (result.spawnError) {
    return 'unavailable';
  }
  return result.exitCode === 0 ? 'granted' : 'denied';
}

/** 探测输入权限：读取 UI 脚本开关，不发送真实输入 */
export async function probeMacInput(
  runner: CommandRunner,
): Promise<'granted' | 'denied' | 'unavailable'> {
  const result = await runner.run('osascript', ['-e', MAC_INPUT_PROBE_OSA]);
  if (result.spawnError) {
    return 'unavailable';
  }
  if (result.exitCode !== 0) {
    return 'denied';
  }
  return result.stdout.trim().toLowerCase() === 'true' ? 'granted' : 'denied';
}
