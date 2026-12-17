// CUA 平台 helper 路径解析：打包态指向安装包 resources/binaries，开发态优先使用本仓已落位的原生构建产物。
// 两处产物都缺失时返回 undefined，由官方 provider 自行使用 node_modules 内的默认路径与构建流程。
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** CUA helper 路径解析环境 */
export interface CuaHelperPathEnv {
  /** 目标平台，缺省取当前进程平台 */
  platform?: NodeJS.Platform;
  /** 目标架构，缺省取当前进程架构 */
  arch?: string;
  /** 安装资源根目录，缺省取 process.resourcesPath */
  resourcesPath?: string;
  /** 是否强制按打包态解析（缺省按 app.asar 是否存在判定） */
  isPackaged?: boolean;
  /** 开发态仓库根目录，缺省取 process.cwd() */
  repoRoot?: string;
}

// Windows helper 可执行文件名
const WINDOWS_HELPER_NAME = 'dsh-cua-windows.exe';
// macOS 应用包可执行文件相对目录
const MACOS_APP_EXECUTABLE_SUBPATH = path.join('DSH Computer Use.app', 'Contents', 'MacOS', 'dsh-cua-native');
// macOS 应用包清单文件相对目录
const MACOS_APP_PLIST_SUBPATH = path.join('DSH Computer Use.app', 'Contents', 'Info.plist');
// macOS 应用包回执里的 bundle 摘要格式
const BUNDLE_HASH_PATTERN = /^[a-f0-9]{64}$/u;

/**
 * 解析平台 helper 路径
 * @param env 解析环境（测试可注入平台、架构、资源目录与开发态仓库根目录）
 * @returns 可用的 helper 绝对路径；不支持平台/架构或产物缺失时返回 undefined
 */
export function resolveCuaHelperPath(env: CuaHelperPathEnv = {}): string | undefined {
  // 目标平台与架构
  const platform = env.platform ?? process.platform;
  const arch = env.arch ?? process.arch;
  if (platform !== 'win32' && platform !== 'darwin') {
    return undefined;
  }
  if (arch !== 'x64' && arch !== 'arm64') {
    return undefined;
  }
  // 打包态判定与产物根目录：安装包看 resourcesPath，开发态看仓库内已落位的资源目录
  const resourcesPath = env.resourcesPath ?? process.resourcesPath;
  const packaged = env.isPackaged ?? (typeof resourcesPath === 'string' && existsSync(path.join(resourcesPath, 'app.asar')));
  if (packaged) {
    if (typeof resourcesPath !== 'string' || resourcesPath.length === 0) {
      return undefined;
    }
    return resolvePlatformHelper(path.join(resourcesPath, 'binaries'), platform);
  }
  // 开发态产物根目录：仓库 resources/binaries/<platform>-<arch>
  const repoRoot = env.repoRoot ?? process.cwd();
  const developmentRoot = path.join(repoRoot, 'resources', 'binaries', `${platform}-${arch}`);
  return resolvePlatformHelper(developmentRoot, platform);
}

/**
 * 在指定产物根目录解析平台 helper 可执行文件
 * @param binariesDir 产物根目录（其下含 cua-windows 或 cua-macos）
 * @param platform 目标平台
 * @returns helper 绝对路径；缺失或回执非法时返回 undefined
 */
function resolvePlatformHelper(binariesDir: string, platform: 'win32' | 'darwin'): string | undefined {
  // Windows helper 可执行文件
  if (platform === 'win32') {
    const executable = path.join(binariesDir, 'cua-windows', WINDOWS_HELPER_NAME);
    return existsSync(executable) ? executable : undefined;
  }
  // macOS 应用包回执路径
  const receiptPath = path.join(binariesDir, 'cua-macos', 'current.json');
  try {
    // 解析回执中的 bundle 摘要
    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8')) as { bundle?: unknown };
    if (typeof receipt.bundle !== 'string' || !BUNDLE_HASH_PATTERN.test(receipt.bundle)) {
      return undefined;
    }
    // 应用包目录
    const bundleDir = path.join(binariesDir, 'cua-macos', receipt.bundle);
    // 应用包可执行文件与清单文件
    const executable = path.join(bundleDir, MACOS_APP_EXECUTABLE_SUBPATH);
    const plist = path.join(bundleDir, MACOS_APP_PLIST_SUBPATH);
    return existsSync(executable) && existsSync(plist) ? executable : undefined;
  } catch {
    return undefined;
  }
}
