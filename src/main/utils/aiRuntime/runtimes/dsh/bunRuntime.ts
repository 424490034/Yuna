// info DSH 子进程 Bun 执行器解析（硬失败语义）
// info 捆绑 Bun 是 DSH 运行时唯一执行器：缺失/版本不匹配时直接抛错并提示补齐，
// info 不做 Electron-as-Node 回退（未验证路径）

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { getBinaryName, getBundledBinariesDir } from '../../../binary/binaryResolver';

// info execFile 的 Promise 化包装
const execFileAsync = promisify(execFile);

// info 版本标记文件名（download-binaries 供应链写入，缺失视为捆绑不完整）
const BUN_VERSION_MARKER = '.bun-version';

// info 解析捆绑 Bun 执行器路径；校验失败时抛错（供应链补齐：pnpm run download:binaries）
export async function resolveDshBunRuntime(): Promise<string> {
  // info 传入所需文件：解析时跳过不含 bun 的残留平台子目录，避免遮蔽新平铺目录
  const bundledDir = getBundledBinariesDir([getBinaryName('bun'), BUN_VERSION_MARKER]);
  const executable = path.join(bundledDir, getBinaryName('bun'));
  // info 版本标记与实测版本必须一致，防止残留旧 Bun 与运行时清单漂移
  const expectedVersion = (await readFile(path.join(bundledDir, BUN_VERSION_MARKER), 'utf8')).trim();
  const { stdout } = await execFileAsync(executable, ['--version'], {
    timeout: 10_000,
    windowsHide: true,
  });
  const version = stdout.trim();
  if (!expectedVersion || version !== expectedVersion) {
    throw new Error(`捆绑 Bun 版本不匹配: 期望 ${expectedVersion || '版本标记'}, 实际 ${version || '无输出'}`);
  }
  return executable;
}
