/**
 * Path Utilities
 * Cross-platform path resolution helpers
 */
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'path';
import { homedir } from 'os';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'fs';

// info 主进程与 Jest 均以 CJS 运行，__dirname 始终可用
// info import.meta 在 CJS 编译下为语法错误，ESM 场景回退到进程工作目录（当前无 ESM 主进程产物）
const nodeRequire = createRequire(
  typeof __dirname !== 'undefined' ? join(__dirname, '/') : `${process.cwd()}/`,
);
type ElectronAppLike = Pick<
  typeof import('electron').app,
  'isPackaged' | 'getPath' | 'getAppPath'
>;

export {
  quoteForCmd,
  needsWinShell,
  prepareWinSpawn,
  normalizeNodeRequirePathForNodeOptions,
  appendNodeRequireToNodeOptions,
} from './win-shell';

export function getElectronApp() {
  if (process.versions?.electron) {
    return (nodeRequire('electron') as typeof import('electron')).app;
  }

  const fallbackUserData =
    process.env.YUANX_USER_DATA_DIR?.trim() || join(homedir(), '.yuanx');
  const fallbackAppPath = process.cwd();
  const fallbackApp: ElectronAppLike = {
    isPackaged: false,
    getPath: (name) => {
      if (name === 'userData') return fallbackUserData;
      return fallbackUserData;
    },
    getAppPath: () => fallbackAppPath,
  };
  return fallbackApp;
}

/**
 * Expand ~ to home directory
 */
export function expandPath(path: string): string {
  if (path.startsWith('~')) {
    return path.replace('~', homedir());
  }
  return path;
}

/**
 * Get OpenClaw config directory
 */
export function getOpenClawConfigDir(): string {
  return join(homedir(), '.openclaw');
}

/**
 * 解析 OpenClaw 状态目录（受 OPENCLAW_STATE_DIR 环境变量覆盖）。
 * 默认为 ~/.openclaw。
 */
export function resolveOpenClawStateDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.OPENCLAW_STATE_DIR?.trim();
  return resolve(expandPath(configured || join(homedir(), '.openclaw')));
}

/**
 * 解析 OpenClaw 主配置文件路径（受 OPENCLAW_CONFIG_PATH 环境变量覆盖）。
 * 默认为 <stateDir>/openclaw.json。
 */
export function resolveOpenClawConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.OPENCLAW_CONFIG_PATH?.trim();
  return resolve(expandPath(configured || join(resolveOpenClawStateDir(env), 'openclaw.json')));
}

/**
 * 解析 OpenClaw 配置文件所在目录（即 resolveOpenClawConfigPath 的 dirname）。
 */
export function resolveOpenClawConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  return dirname(resolveOpenClawConfigPath(env));
}

/**
 * Get OpenClaw skills directory
 */
export function getOpenClawSkillsDir(): string {
  return join(getOpenClawConfigDir(), 'skills');
}

/**
 * Get YuanX config directory（YuanX 配置路径）
 * 使用 ~/.yuanx 作为配置目录
 */
export function getYuanXConfigDir(): string {
  return join(homedir(), '.yuanx');
}

/**
 * Get config directory
 */
export function getYuanConfigDir(): string {
  return join(homedir(), '.yuan-platform');
}

/**
 * Get YuanX logs directory
 */
export function getLogsDir(): string {
  return join(getElectronApp().getPath('userData'), 'logs');
}

/**
 * Get YuanX data directory
 */
export function getDataDir(): string {
  return getElectronApp().getPath('userData');
}

/**
 * Ensure directory exists
 */
export function ensureDir(dir: string): void {
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
}

/**
 * Get resources directory (for bundled assets)
 */
export function getResourcesDir(): string {
  if (getElectronApp().isPackaged) {
    return join(process.resourcesPath, 'resources');
  }
  return join(getElectronApp().getAppPath(), 'resources');
}

/**
 * Get preload script path
 */
export function getPreloadPath(): string {
  return join(__dirname, '../preload/index.js');
}

/**
 * Get OpenClaw package directory
 * - Production (packaged): from resources/openclaw (copied by electron-builder extraResources)
 * - Development: from node_modules/openclaw
 * - 兼容 Electron >= 42.11：dev 下 `electron .` 运行时 app.isPackaged 可能为 true，
 *   因此 packaged 分支必须校验目录真实存在，否则回退到 dev 路径
 */
export function getOpenClawDir(): string {
  if (getElectronApp().isPackaged) {
    const packagedDir = join(process.resourcesPath, 'openclaw');
    if (existsSync(packagedDir)) {
      return packagedDir;
    }
  }
  // Development: use node_modules/openclaw from project root
  return join(getElectronApp().getAppPath(), 'node_modules/openclaw');
}

/**
 * Get OpenClaw package directory resolved to a real path.
 * Useful when consumers need deterministic module resolution under pnpm symlinks.
 */
export function getOpenClawResolvedDir(): string {
  const dir = getOpenClawDir();
  if (!existsSync(dir)) {
    return dir;
  }
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

/**
 * Get OpenClaw entry script path (openclaw.mjs)
 */
export function getOpenClawEntryPath(): string {
  return join(getOpenClawDir(), 'openclaw.mjs');
}

/**
 * Get ClawHub CLI entry script path (clawdhub.js)
 */
export function getClawHubCliEntryPath(): string {
  return join(
    getElectronApp().getAppPath(),
    'node_modules',
    'clawhub',
    'bin',
    'clawdhub.js',
  );
}

/**
 * Get ClawHub CLI binary path (node_modules/.bin)
 */
export function getClawHubCliBinPath(): string {
  const binName = process.platform === 'win32' ? 'clawhub.cmd' : 'clawhub';
  return join(getElectronApp().getAppPath(), 'node_modules', '.bin', binName);
}

/**
 * Check if OpenClaw package exists
 */
export function isOpenClawPresent(): boolean {
  const dir = getOpenClawDir();
  const pkgJsonPath = join(dir, 'package.json');
  return existsSync(dir) && existsSync(pkgJsonPath);
}

/**
 * Check if OpenClaw is built (has dist folder)
 * For the npm package, this should always be true since npm publishes the built dist.
 */
export function isOpenClawBuilt(): boolean {
  const dir = getOpenClawDir();
  const distDir = join(dir, 'dist');
  const hasDist = existsSync(distDir);
  return hasDist;
}

/**
 * Get OpenClaw status for environment check
 */
export interface OpenClawStatus {
  packageExists: boolean;
  isBuilt: boolean;
  entryPath: string;
  dir: string;
  version?: string;
}

export function getOpenClawStatus(): OpenClawStatus {
  const dir = getOpenClawDir();
  let version: string | undefined;

  // Try to read version from package.json
  try {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
      version = pkg.version;
    }
  } catch {
    // Ignore version read errors
  }

  const status: OpenClawStatus = {
    packageExists: isOpenClawPresent(),
    isBuilt: isOpenClawBuilt(),
    entryPath: getOpenClawEntryPath(),
    dir,
    version,
  };

  try {
    const { logger } = nodeRequire('./logger') as typeof import('./logger');
    logger.info('OpenClaw status:', status);
  } catch {
    // Ignore logger bootstrap issues in non-Electron contexts such as unit tests.
  }
  return status;
}
