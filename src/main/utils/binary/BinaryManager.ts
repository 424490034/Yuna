/**
 * BinaryManager — 二进制文件管理服务
 *
 * 功能：
 * 1. 启动时将 bundled 二进制（rg）从打包资源目录解包到运行时目录
 * 2. 版本标记校验，避免重复解包
 * 3. 跨平台兼容
 *
 * 运行时目录：~/.yuan-platform/bin/
 * 打包资源目录：resources/binaries/<platform>/
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { getBinaryName } from './binaryResolver';
import { getRuntimeBinDir } from './binaryEnv';

// 日志前缀
const LOG_PREFIX = '[BinaryManager]';

// Bundled 工具定义列表
// 与 download-binaries.js 的 TOOLS 定义保持一致
const BUNDLED_TOOLS: Array<{
  name: string;
  binaries: string[];
  versionFile: string;
  internal?: boolean;
}> = [
  { name: 'rg', binaries: ['rg'], versionFile: '.rg-version' },
  // mise 和 MinGit 预留，注册但不参与启动解包
  { name: 'mise', binaries: ['mise'], versionFile: '.mise-version', internal: true },
  { name: 'mingit', binaries: ['git/cmd/git.exe'], versionFile: '.mingit-version', internal: true },
];

/**
 * 获取打包资源目录
 * 开发时：<projectRoot>/resources/binaries/<platform>/
 * 打包后：<resources>/binaries/<platform>/
 */
function getBundledDir(): string {
  const platformDir = `${process.platform}-${process.arch}`;
  try {
    if (process.resourcesPath) {
      return resolve(join(process.resourcesPath, 'binaries', platformDir));
    }
  } catch {
    // 非 Electron 环境
  }
  // 开发环境：从 main 目录回溯到项目根
  return resolve(join(__dirname, '..', '..', '..', '..', 'resources', 'binaries', platformDir));
}

/**
 * 读取版本标记文件
 */
function readVersionMarker(filePath: string): string | null {
  try {
    const content = readFileSync(filePath, 'utf-8').trim();
    return content || null;
  } catch {
    return null;
  }
}

/**
 * 初始化 BinaryManager
 * 将 bundled 二进制解包到运行时目录
 * 在应用启动时调用
 */
export async function initBinaryManager(): Promise<void> {
  const bundledDir = getBundledDir();
  const binDir = getRuntimeBinDir();

  if (!existsSync(bundledDir)) {
    console.log(`${LOG_PREFIX} Bundled directory not found: ${bundledDir}, skipping extraction`);
    return;
  }

  mkdirSync(binDir, { recursive: true });

  for (const tool of BUNDLED_TOOLS) {
    if (tool.internal) continue;

    try {
      const binaries = tool.binaries.map((bin) => getBinaryName(bin));
      const versionPath = join(bundledDir, tool.versionFile);
      const bundledVersion = readVersionMarker(versionPath);

      if (!bundledVersion) {
        console.log(`${LOG_PREFIX} Version marker missing for ${tool.name}: ${versionPath}, skipping`);
        continue;
      }

      // 检查是否已是最新版本
      const installedVersion = readVersionMarker(join(binDir, tool.versionFile));
      const allExist = binaries.every((bin) => existsSync(join(binDir, bin)));

      if (allExist && bundledVersion === installedVersion) {
        console.log(`${LOG_PREFIX} ${tool.name} ${bundledVersion} already up to date`);
        continue;
      }

      // 解包二进制
      for (const bin of binaries) {
        const src = join(bundledDir, bin);
        const dest = join(binDir, bin);

        if (!existsSync(src)) {
          console.log(`${LOG_PREFIX} Missing bundled binary for ${tool.name}: ${src}`);
          continue;
        }

        // 使用 .tmp 后缀然后 rename，避免 Windows 上文件被占用时的写入失败
        const tmp = `${dest}.tmp-${process.pid}`;
        copyFileSync(src, tmp);
        if (process.platform !== 'win32') {
          chmodSync(tmp, 0o755);
        }
        rmSync(dest, { force: true });
        try {
          renameSync(tmp, dest);
        } catch {
          // rename 跨设备可能失败，使用 copy 替代
          copyFileSync(tmp, dest);
          rmSync(tmp, { force: true });
        }

        console.log(`${LOG_PREFIX} Extracted ${tool.name} binary to ${dest}`);
      }

      // 写入版本标记
      writeFileSync(join(binDir, tool.versionFile), bundledVersion, 'utf-8');
      console.log(`${LOG_PREFIX} ${tool.name} ${bundledVersion} extracted successfully`);
    } catch (err) {
      console.error(`${LOG_PREFIX} Failed to extract ${tool.name}:`, err);
    }
  }
}

export default { initBinaryManager };