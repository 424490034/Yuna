/**
 * 二进制路径解析器
 * 按 shims → cherry.bin 顺序查找二进制文件
 */
import { join, resolve } from 'path';
import { existsSync } from 'fs';
import { getBinarySearchDirs, getRuntimeBinDir } from './binaryEnv';

/**
 * 跨平台二进制名
 * Windows 加 .exe 后缀
 */
export function getBinaryName(name: string): string {
  return process.platform === 'win32' ? `${name}.exe` : name;
}

/**
 * 获取打包时的二进制资源目录（binaries）
 * 路径：resources/binaries/<platform>/
 * 开发时：<appRoot>/resources/binaries/<platform>/
 * 打包后：<resources>/binaries/<platform>/
 * 对应工具：rg、mise、MinGit
 */
export function getBundledBinariesDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  // 尝试 Electron 打包环境
  if (process.resourcesPath) {
    return resolve(join(process.resourcesPath, 'binaries', platformDir));
  }
  // 开发环境
  return resolve(
    join(
      __dirname,
      '..',
      '..',
      '..',
      '..',
      'resources',
      'binaries',
      platformDir,
    ),
  );
}

/**
 * 获取打包时的二进制资源目录（bin）
 * 路径：resources/bin/<platform>/
 * 开发时：<appRoot>/resources/bin/<platform>/
 * 打包后：<resources>/bin/<platform>/
 * 对应工具：uv、node
 */
export function getBundledBinDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  if (process.resourcesPath) {
    return resolve(join(process.resourcesPath, 'bin', platformDir));
  }
  return resolve(
    join(__dirname, '..', '..', '..', '..', 'resources', 'bin', platformDir),
  );
}

/**
 * 按优先级顺序查找二进制文件路径
 * 搜索顺序：shims → cherry.bin（运行时目录）
 * @param name - 二进制名称（不含平台后缀）
 * @returns 完整路径，如果未找到则返回 null
 */
export function getBinaryPath(name: string): string | null {
  const binaryName = getBinaryName(name);
  const searchDirs = getBinarySearchDirs();

  for (const dir of searchDirs) {
    const fullPath = join(dir, binaryName);
    if (existsSync(fullPath)) {
      return fullPath;
    }
  }

  return null;
}

/**
 * 检查二进制是否存在
 * @param name - 二进制名称（不含平台后缀）
 */
export function isBinaryExists(name: string): boolean {
  return getBinaryPath(name) !== null;
}

export default {
  getBinaryName,
  getBinaryPath,
  isBinaryExists,
  getBundledBinariesDir,
  getBundledBinDir,
  getRuntimeBinDir,
};