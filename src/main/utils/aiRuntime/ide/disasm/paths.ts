import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { DisasmBackend } from './backend';

/** 解析反汇编数据根目录，默认位于用户目录下 */
export function resolveDefaultStoreRoot(): string {
  const configured = process.env.YUNA_DISASM_STORE_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(os.homedir(), '.yuna', 'disasm');
}

/** 解析 worker 脚本所在目录 */
function resolveWorkerDir(): string[] {
  const directories: string[] = [];
  const explicit = process.env.YUNA_DISASM_WORKER_DIR?.trim();
  if (explicit) {
    directories.push(path.resolve(explicit));
  }
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    directories.push(path.join(resourcesPath, 'disasm'));
  }
  directories.push(path.join(process.cwd(), 'resources', 'disasm'));
  directories.push(path.resolve(__dirname, '../../../../../../resources/disasm'));
  return directories;
}

/** 定位后端 worker 脚本；缺失返回 undefined */
export function resolveWorkerScriptPath(backend: DisasmBackend): string | undefined {
  for (const directory of resolveWorkerDir()) {
    const candidate = path.join(directory, backend.workerFile);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** worker 日志文件路径 */
export function workerLogPath(storeRoot: string, unitKey: string): string {
  const safeKey = unitKey.replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(storeRoot, 'logs', `${safeKey}.log`);
}

/** worker 端口文件路径 */
export function workerEndpointPath(
  storeRoot: string,
  unitKey: string,
  suffix: string,
): string {
  const safeKey = unitKey.replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(storeRoot, 'run', `${safeKey}-${suffix}.port`);
}
