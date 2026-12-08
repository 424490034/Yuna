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
 * 判断目录是否包含全部指定文件
 * @param dir - 目标目录
 * @param required - 所需文件名列表
 */
function containsAll(dir: string, required: readonly string[]): boolean {
  return required.every((name) => existsSync(join(dir, name)));
}

/**
 * 在打包环境中解析捆绑资源目录
 * 新包把 <platform>-<arch> 内容平铺到根目录，旧安装可能残留同名平台子目录；
 * 因此按「是否含所需文件」择目录，避免残留子目录遮蔽新平铺目录。
 * @param subdir - resources 下的子目录名（binaries / bin）
 * @param required - 所需文件名列表（为空时仅按存在性选择）
 * @returns 命中目录；未命中返回空串
 */
function resolvePackagedDir(subdir: string, required: readonly string[]): string {
  if (!process.resourcesPath) {
    return '';
  }
  const root = resolve(join(process.resourcesPath, subdir));
  // info 平台子目录仅作为旧布局兜底，排在平铺根目录之后
  const candidates = [root, resolve(join(root, `${process.platform}-${process.arch}`))];
  if (required.length > 0) {
    for (const candidate of candidates) {
      if (existsSync(candidate) && containsAll(candidate, required)) {
        return candidate;
      }
    }
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return '';
}

/**
 * 获取打包时的二进制资源目录（binaries）
 * 路径：resources/binaries/
 * 开发时：<appRoot>/resources/binaries/<platform>/
 * 打包后：内容平铺在 <resources>/binaries/ 根目录（三平台 extraResources 均平铺）
 * 对应工具：rg、mise、MinGit、bun、gh
 * @param required - 所需文件名列表；提供时优先返回真正含这些文件的目录
 */
export function getBundledBinariesDir(required: readonly string[] = []): string {
  const packaged = resolvePackagedDir('binaries', required);
  if (packaged) return packaged;
  // 开发环境：electron dev 的 resourcesPath 指向 electron 发行目录（无 bundled binaries），
  // 探测缺失时回退仓库 resources/binaries/<platform>/（dev 下 cwd 恒为 appRoot，规避 bundle 目录层级差异）
  return resolve(process.cwd(), 'resources', 'binaries', `${process.platform}-${process.arch}`);
}

/**
 * 获取打包时的二进制资源目录（bin）
 * 路径：resources/bin/
 * 开发时：<appRoot>/resources/bin/<platform>/
 * 打包后：内容平铺在 <resources>/bin/ 根目录（三平台 extraResources 均平铺）
 * 对应工具：uv
 * @param required - 所需文件名列表；提供时优先返回真正含这些文件的目录
 */
export function getBundledBinDir(required: readonly string[] = []): string {
  const packaged = resolvePackagedDir('bin', required);
  if (packaged) return packaged;
  // 开发环境：electron dev 的 resourcesPath 指向 electron 发行目录（无 bundled binaries），
  // 探测缺失时回退仓库 resources/bin/<platform>/（dev 下 cwd 恒为 appRoot，规避 bundle 目录层级差异）
  return resolve(process.cwd(), 'resources', 'bin', `${process.platform}-${process.arch}`);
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