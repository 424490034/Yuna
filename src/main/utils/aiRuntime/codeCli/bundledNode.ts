// info 内置 node/npm 路径解析（dev 与打包双模式，三平台）

import { app } from 'electron';
import { homedir } from 'node:os';
import { join } from 'node:path';

/**
 * 获取内置 node 分发目录
 * - 打包模式：resources/bin（electron-builder extraResources）
 * - dev 模式：appPath/resources/bin/<platform>-<arch>
 * 内置 node 发行包含完整 npm 生态（node_modules/npm）
 */
export function getBundledNodeDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'bin')
    : join(app.getAppPath(), 'resources', 'bin', `${process.platform}-${process.arch}`);
}

/**
 * 获取 node 可执行文件所在目录
 * - win32：node 发行解压后 node.exe 位于目录根
 * - darwin/linux：node 位于目录下 bin/
 */
export function getBundledNodeBinDir(): string {
  const nodeDir = getBundledNodeDir();
  return process.platform === 'win32' ? nodeDir : join(nodeDir, 'bin');
}

/**
 * 获取内置 node 可执行文件完整路径
 */
export function getNodeExecutablePath(): string {
  const binName = process.platform === 'win32' ? 'node.exe' : 'node';
  return join(getBundledNodeBinDir(), binName);
}

/**
 * 获取内置 npm-cli.js 完整路径（node 发行附带完整 npm 生态）
 */
export function getNpmCliJsPath(): string {
  return join(getBundledNodeDir(), 'node_modules', 'npm', 'bin', 'npm-cli.js');
}

/**
 * 获取 CLI 全局安装前缀目录（用户目录 .code-cli）
 * 安装到用户目录避免打包模式写应用目录无权限
 */
export function getCliPrefixDir(): string {
  return join(homedir(), '.code-cli');
}

/**
 * 获取 CLI 可执行文件目录（npm 全局 bin）
 * - win32：npm 全局 bin 位于 prefix 根目录（claude.cmd 等 shim 直接生成在 prefix 下，无 bin 子目录）
 * - darwin/linux：npm 全局 bin 位于 prefix/bin
 */
export function getCliBinDir(): string {
  return process.platform === 'win32'
    ? getCliPrefixDir()
    : join(getCliPrefixDir(), 'bin');
}
