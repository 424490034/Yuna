// info 整合包运行时资源校验
// info 校验 ONNX Runtime、FFmpeg 与 Filee 运行时的关键文件

import fs from 'node:fs';
import path from 'node:path';

import { ONNXRUNTIME_LEAVES } from './localModelCatalog';
import { FFMPEG_RUNTIME_VERSION } from '../../../../shared/ide/localFfmpegRuntime';
import { FILEE_VERSION } from '../../filee/types';

/** 判断文件存在 */
function hasFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** 判断目录存在 */
function hasDir(dir: string): boolean {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** 校验 ONNX Runtime 叶子节点 */
export function validateOnnxRuntime(target: string): string | null {
  const leaf = ONNXRUNTIME_LEAVES[process.platform]?.[process.arch];
  if (!leaf) return '当前平台不支持 ONNX Runtime';
  const dir = path.join(target, 'napi-v6', process.platform, process.arch);
  const files = [leaf.binding, ...leaf.sharedLibs];
  const missing = files.filter((file) => !hasFile(path.join(dir, file)));
  return missing.length > 0 ? `缺少 ${missing.join('、')}` : null;
}

/** 校验 FFmpeg 运行时 */
export function validateFfmpeg(target: string): string | null {
  const bin = path.join(target, FFMPEG_RUNTIME_VERSION, 'bin');
  const names = process.platform === 'win32' ? ['ffmpeg.exe', 'ffprobe.exe'] : ['ffmpeg', 'ffprobe'];
  const missing = names.filter((file) => !hasFile(path.join(bin, file)));
  return missing.length > 0 ? `缺少 ${missing.join('、')}` : null;
}

/** 校验 Filee 运行时与引擎目录 */
export function validateFilee(target: string): string | null {
  const cliName = process.platform === 'win32' ? 'filee-cli.exe' : 'filee-cli';
  if (!hasFile(path.join(target, 'app', cliName))) return '缺少 Filee CLI';
  if (!hasDir(path.join(target, 'engines'))) return '缺少 Filee engines 目录';
  try {
    const version = fs.readFileSync(path.join(target, '.version'), 'utf8').trim();
    if (version !== FILEE_VERSION) return `Filee 版本不匹配（需 ${FILEE_VERSION}）`;
  } catch {
    return '缺少 Filee 版本标记';
  }
  return null;
}
