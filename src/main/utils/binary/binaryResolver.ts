/**
 * 二进制路径解析器
 * 按 shims → 运行时二进制目录顺序查找二进制文件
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
 * 打包后：<resources>/binaries/<platform>/，win32 打包内容平铺在 <resources>/binaries/ 根目录
 * 对应工具：rg、mise、MinGit
 */
export function getBundledBinariesDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  // 打包环境：优先 <platform> 子目录（macOS 保留平台子目录），缺失时回退平铺根目录（win32）
  if (process.resourcesPath) {
    const platformed = resolve(join(process.resourcesPath, 'binaries', platformDir));
    // win32 extraResources 的 from 带尾斜杠会平铺内容（无 <platform> 子目录），缺失时回退根目录
    if (existsSync(platformed)) return platformed;
    if (existsSync(resolve(join(process.resourcesPath, 'binaries')))) {
      return resolve(join(process.resourcesPath, 'binaries'));
    }
  }
  // 开发环境：electron dev 的 resourcesPath 指向 electron 发行目录（无 bundled binaries），
  // 探测缺失时回退仓库 resources/binaries/<platform>/（dev 下 cwd 恒为 appRoot，规避 bundle 目录层级差异）
  return resolve(process.cwd(), 'resources', 'binaries', platformDir);
}

/**
 * 获取打包时的二进制资源目录（bin）
 * 路径：resources/bin/<platform>/
 * 开发时：<appRoot>/resources/bin/<platform>/
 * 打包后：<resources>/bin/<platform>/，win32 打包内容平铺在 <resources>/bin/ 根目录
 * 对应工具：uv
 */
export function getBundledBinDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  // 打包环境：优先 <platform> 子目录（macOS 保留平台子目录），缺失时回退平铺根目录（win32）
  if (process.resourcesPath) {
    const platformed = resolve(join(process.resourcesPath, 'bin', platformDir));
    // win32 extraResources 的 from 带尾斜杠会平铺内容（无 <platform> 子目录），缺失时回退根目录
    if (existsSync(platformed)) return platformed;
    if (existsSync(resolve(join(process.resourcesPath, 'bin')))) {
      return resolve(join(process.resourcesPath, 'bin'));
    }
  }
  // 开发环境：electron dev 的 resourcesPath 指向 electron 发行目录（无 bundled binaries），
  // 探测缺失时回退仓库 resources/bin/<platform>/（dev 下 cwd 恒为 appRoot，规避 bundle 目录层级差异）
  return resolve(process.cwd(), 'resources', 'bin', platformDir);
}

/**
 * 按优先级顺序查找二进制文件路径
 * 搜索顺序：shims → 运行时二进制目录（~/.yuan-platform/bin）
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