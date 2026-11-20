// info Linux 截图工具链：优先 ImageMagick import，缺失时回退 scrot
// info 两种工具都缺失时返回明确不可用，不返回空截图

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  isMissingCommand,
  type CommandResult,
  type CommandRunner,
} from '../commandRunner';

/** 截图矩形 */
export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 截图尝试结果 */
export interface CaptureAttempt {
  file: 'import' | 'scrot';
  result: CommandResult;
}

/** 构造截图命令 */
function captureCommand(
  file: 'import' | 'scrot',
  rect: CaptureRect,
  outputPath: string,
): { file: string; args: string[] } {
  if (file === 'import') {
    return {
      file,
      args: [
        '-window',
        'root',
        '-crop',
        `${rect.width}x${rect.height}+${rect.x}+${rect.y}`,
        outputPath,
      ],
    };
  }
  return {
    file,
    args: ['-o', '-a', `${rect.x},${rect.y},${rect.width},${rect.height}`, outputPath],
  };
}

/** 依次尝试 import 与 scrot */
export async function runLinuxCapture(
  runner: CommandRunner,
  rect: CaptureRect,
  outputPath: string,
): Promise<CaptureAttempt> {
  const first = captureCommand('import', rect, outputPath);
  const importResult = await runner.run(first.file, first.args);
  if (!isMissingCommand(importResult)) {
    return { file: 'import', result: importResult };
  }
  const second = captureCommand('scrot', rect, outputPath);
  const scrotResult = await runner.run(second.file, second.args);
  return { file: 'scrot', result: scrotResult };
}

/** 探测截图工具是否可用 */
export async function probeLinuxCapture(
  runner: CommandRunner,
): Promise<'granted' | 'denied' | 'unavailable'> {
  const path = join(tmpdir(), `yuna-capture-probe-${randomUUID()}.png`);
  const attempt = await runLinuxCapture(runner, { x: 0, y: 0, width: 16, height: 16 }, path);
  await fs.unlink(path).catch(() => undefined);
  if (attempt.result.spawnError && attempt.file === 'scrot') {
    return 'unavailable';
  }
  return attempt.result.exitCode === 0 ? 'granted' : 'denied';
}
