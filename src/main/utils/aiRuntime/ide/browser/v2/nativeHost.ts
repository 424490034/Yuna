// info Browser Relay v2 原生消息主机：清单生成、跨平台注册、启动器与 relay 发现文件
// info 扩展只通过原生消息连接，relay 端点由应用写入发现文件，扩展侧不再配置固定端口

import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

import {
  BROWSER_RELAY_NATIVE_HOST_NAME,
  NATIVE_HOST_PROTOCOL_VERSION,
} from './protocol';

/** 支持的浏览器 */
export type RelayNativeHostBrowser = 'chrome' | 'edge' | 'firefox';

/** 全部浏览器 */
export const RELAY_NATIVE_HOST_BROWSERS: RelayNativeHostBrowser[] = ['chrome', 'edge', 'firefox'];

/** 原生主机安装子目录（相对 userData） */
export const BROWSER_RELAY_NATIVE_HOST_DIR = path.join('browser-relay', 'native-host');

/** relay 发现文件相对 userData 的路径 */
export const BROWSER_RELAY_DISCOVERY_FILE = path.join('browser-relay', 'relay-endpoint.json');

/** 原生主机脚本文件名 */
export const RELAY_NATIVE_HOST_SCRIPT = 'host.mjs';

/** 原生主机核心脚本文件名 */
export const RELAY_NATIVE_HOST_CORE = 'host-core.js';

/** 原生主机启动器文件名 */
export const RELAY_NATIVE_HOST_LAUNCHER = {
  win32: 'yuna-browser-relay-host.cmd',
  darwin: 'yuna-browser-relay-host',
  linux: 'yuna-browser-relay-host',
} as const;

/** 各浏览器清单文件名 */
export const RELAY_NATIVE_HOST_MANIFEST_FILES: Record<RelayNativeHostBrowser, string> = {
  chrome: `${BROWSER_RELAY_NATIVE_HOST_NAME}.chrome.json`,
  edge: `${BROWSER_RELAY_NATIVE_HOST_NAME}.edge.json`,
  firefox: `${BROWSER_RELAY_NATIVE_HOST_NAME}.firefox.json`,
};

/** Windows 注册表键 */
export const RELAY_NATIVE_HOST_REGISTRY_KEYS: Record<RelayNativeHostBrowser, string> = {
  chrome: `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${BROWSER_RELAY_NATIVE_HOST_NAME}`,
  edge: `HKCU\\Software\\Microsoft\\Edge\\NativeMessagingHosts\\${BROWSER_RELAY_NATIVE_HOST_NAME}`,
  firefox: `HKCU\\Software\\Mozilla\\NativeMessagingHosts\\${BROWSER_RELAY_NATIVE_HOST_NAME}`,
};

/** macOS 清单目录 */
const DARWIN_MANIFEST_DIRECTORIES: Record<RelayNativeHostBrowser, string> = {
  chrome: 'Library/Application Support/Google/Chrome/NativeMessagingHosts',
  edge: 'Library/Application Support/Microsoft Edge/NativeMessagingHosts',
  firefox: 'Library/Application Support/Mozilla/NativeMessagingHosts',
};

/** Linux 清单目录 */
const LINUX_MANIFEST_DIRECTORIES: Record<
  RelayNativeHostBrowser,
  { root: 'config' | 'home'; segments: string }
> = {
  chrome: { root: 'config', segments: 'google-chrome/NativeMessagingHosts' },
  edge: { root: 'config', segments: 'microsoft-edge/NativeMessagingHosts' },
  firefox: { root: 'home', segments: '.mozilla/native-messaging-hosts' },
};

/** relay 发现信息 */
export interface RelayDiscoveryInfo {
  /** 协议版本 */
  protocolVersion: number;
  /** relay 监听端口 */
  port: number;
  /** 访问令牌 */
  token: string;
  /** 应用进程 id */
  pid: number;
  /** 写入时间 */
  updatedAt: number;
}

/** 发现文件读取结果 */
export interface RelayDiscoveryReadResult {
  /** 是否可用 */
  ok: boolean;
  /** 发现信息 */
  info?: RelayDiscoveryInfo;
  /** 不可用原因 */
  reason?: string;
}

/** 原生主机注册依赖 */
export interface RelayNativeHostRegistry {
  /** 写入注册表 */
  write(browser: RelayNativeHostBrowser, manifestPath: string): Promise<boolean>;
  /** 删除注册表 */
  delete(browser: RelayNativeHostBrowser): Promise<boolean>;
}

/** 原生主机路径参数 */
export interface RelayNativeHostPathInput {
  /** 目标平台 */
  platform?: NodeJS.Platform;
  /** 用户主目录 */
  home?: string;
  /** 配置目录 */
  configHome?: string;
  /** 安装目录 */
  installDir?: string;
}

/** 原生主机安装参数 */
export interface InstallRelayNativeHostInput extends RelayNativeHostPathInput {
  /** Chromium 扩展标识 */
  chromiumExtensionIds: string[];
  /** Firefox 扩展标识 */
  firefoxExtensionIds?: string[];
  /** 脚本源目录 */
  sourceDir?: string;
  /** 启动器使用的可执行文件 */
  executablePath?: string;
  /** 注册表依赖 */
  registry?: RelayNativeHostRegistry;
}

/** 原生主机安装结果 */
export interface InstallRelayNativeHostResult {
  /** 是否成功 */
  ok: boolean;
  /** 已安装浏览器 */
  installed: RelayNativeHostBrowser[];
  /** 失败原因 */
  reason?: string;
  /** 警告信息 */
  warnings?: string[];
}

/** 解析发现文件路径 */
export function resolveRelayDiscoveryPath(userDataDir: string): string {
  return path.join(userDataDir, BROWSER_RELAY_DISCOVERY_FILE);
}

/** 写入 relay 发现文件（权限尽量收紧） */
export async function writeRelayDiscovery(input: {
  targetPath: string;
  port: number;
  token: string;
  pid: number;
  now?: () => number;
}): Promise<RelayDiscoveryInfo> {
  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    throw new Error('relay 端口不合法');
  }
  if (!input.token || input.token.length > 256) {
    throw new Error('relay 令牌不合法');
  }
  const info: RelayDiscoveryInfo = {
    protocolVersion: NATIVE_HOST_PROTOCOL_VERSION,
    port: input.port,
    token: input.token,
    pid: input.pid,
    updatedAt: (input.now ?? Date.now)(),
  };
  await fsp.mkdir(path.dirname(input.targetPath), { recursive: true });
  await fsp.writeFile(input.targetPath, `${JSON.stringify(info, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  return info;
}

/** 读取并校验 relay 发现文件 */
export async function readRelayDiscovery(input: {
  targetPath: string;
  now?: () => number;
  maxAgeMs?: number;
  isProcessAlive?: (pid: number) => boolean;
}): Promise<RelayDiscoveryReadResult> {
  let raw: string;
  try {
    raw = await fsp.readFile(input.targetPath, 'utf8');
  } catch {
    return { ok: false, reason: 'discovery-missing' };
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, reason: 'discovery-invalid-json' };
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'discovery-invalid-shape' };
  }
  const record = value as Record<string, unknown>;
  const port = record.port;
  const token = record.token;
  const pid = record.pid;
  const updatedAt = record.updatedAt;
  const protocolVersion = record.protocolVersion;
  if (
    typeof port !== 'number' ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof token !== 'string' ||
    token.length === 0 ||
    typeof pid !== 'number' ||
    !Number.isInteger(pid) ||
    pid < 1 ||
    typeof updatedAt !== 'number' ||
    !Number.isFinite(updatedAt) ||
    typeof protocolVersion !== 'number'
  ) {
    return { ok: false, reason: 'discovery-invalid-fields' };
  }
  if (protocolVersion !== NATIVE_HOST_PROTOCOL_VERSION) {
    return { ok: false, reason: 'discovery-protocol-mismatch' };
  }
  const now = (input.now ?? Date.now)();
  if (input.maxAgeMs !== undefined && now - updatedAt > input.maxAgeMs) {
    return { ok: false, reason: 'discovery-expired' };
  }
  const isAlive = input.isProcessAlive ?? defaultIsProcessAlive;
  if (!isAlive(pid)) {
    return { ok: false, reason: 'discovery-owner-gone' };
  }
  return {
    ok: true,
    info: { protocolVersion, port, token, pid, updatedAt },
  };
}

/** 删除发现文件 */
export async function removeRelayDiscovery(targetPath: string): Promise<void> {
  await fsp.rm(targetPath, { force: true });
}

/** 判断进程是否存活 */
function defaultIsProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** 校验 Chromium 扩展标识 */
export function isValidChromiumExtensionId(value: string): boolean {
  return /^[a-p]{32}$/.test(value);
}

/** 校验 Firefox 扩展标识 */
export function isValidFirefoxExtensionId(value: string): boolean {
  return /^[A-Za-z0-9._@-]{1,128}$/.test(value);
}

/** 计算未打包扩展的 Chrome 扩展标识 */
export function extensionIdForPath(
  absolutePath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const bytes =
    platform === 'win32'
      ? Buffer.from(absolutePath.replace(/^[a-z]:/, (drive) => drive.toUpperCase()), 'utf16le')
      : Buffer.from(absolutePath, 'utf8');
  const hex = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
  return Array.from(hex, (digit) => String.fromCharCode(97 + Number.parseInt(digit, 16))).join('');
}

/** 解析未打包扩展目录对应的扩展标识 */
export async function unpackedExtensionId(
  dir: string,
  platform: NodeJS.Platform = process.platform,
): Promise<string | null> {
  try {
    await fsp.access(path.join(dir, 'manifest.json'));
  } catch {
    return null;
  }
  const absolutePath =
    platform === 'win32'
      ? path.resolve(dir)
      : await fsp.realpath(dir).catch(() => path.resolve(dir));
  return extensionIdForPath(absolutePath, platform);
}

/** 规范化扩展标识并去重 */
export function normalizeExtensionIds(
  browser: RelayNativeHostBrowser,
  ids: readonly string[],
): string[] {
  const validator =
    browser === 'firefox' ? isValidFirefoxExtensionId : isValidChromiumExtensionId;
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of ids) {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value || seen.has(value)) {
      continue;
    }
    if (!validator(value)) {
      throw new Error(`扩展标识格式不合法: ${value}`);
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

/** 原生消息主机清单 */
export interface RelayNativeHostManifest {
  /** 主机名 */
  name: string;
  /** 描述 */
  description: string;
  /** 启动器绝对路径 */
  path: string;
  /** 传输类型 */
  type: 'stdio';
  /** Chromium 允许来源 */
  allowed_origins?: string[];
  /** Firefox 允许扩展 */
  allowed_extensions?: string[];
}

/** 生成原生消息主机清单 */
export function buildRelayNativeHostManifest(input: {
  browser: RelayNativeHostBrowser;
  launcherPath: string;
  extensionIds: readonly string[];
}): RelayNativeHostManifest {
  const ids = normalizeExtensionIds(input.browser, input.extensionIds);
  if (ids.length === 0) {
    throw new Error('至少需要一个扩展标识');
  }
  const base = {
    name: BROWSER_RELAY_NATIVE_HOST_NAME,
    description: 'Yuna 浏览器中继原生消息主机',
    path: input.launcherPath,
    type: 'stdio' as const,
  };
  return input.browser === 'firefox'
    ? { ...base, allowed_extensions: ids }
    : { ...base, allowed_origins: ids.map((id) => `chrome-extension://${id}/`) };
}

/** 解析各浏览器清单路径 */
export function resolveRelayNativeHostManifestPaths(input: {
  platform: NodeJS.Platform;
  installDir: string;
  home: string;
  configHome: string;
}): Record<RelayNativeHostBrowser, string> {
  const result = {} as Record<RelayNativeHostBrowser, string>;
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const file = RELAY_NATIVE_HOST_MANIFEST_FILES[browser];
    if (input.platform === 'win32') {
      result[browser] = path.join(input.installDir, file);
      continue;
    }
    if (input.platform === 'darwin') {
      result[browser] = path.join(input.home, DARWIN_MANIFEST_DIRECTORIES[browser], file);
      continue;
    }
    const linux = LINUX_MANIFEST_DIRECTORIES[browser];
    result[browser] = path.join(linux.root === 'config' ? input.configHome : input.home, linux.segments, file);
  }
  return result;
}

/** 解析平台对应的启动器文件名 */
function resolveLauncherName(platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return RELAY_NATIVE_HOST_LAUNCHER.win32;
  }
  if (platform === 'darwin') {
    return RELAY_NATIVE_HOST_LAUNCHER.darwin;
  }
  return RELAY_NATIVE_HOST_LAUNCHER.linux;
}

/** 生成启动器文本 */
export function buildRelayNativeHostLauncher(
  platform: NodeJS.Platform,
  executablePath: string,
  scriptPath: string,
): string {
  if (platform === 'win32') {
    const exe = executablePath.replace(/%/g, '%%');
    const script = scriptPath.replace(/%/g, '%%');
    return `@echo off\r\nsetlocal DisableDelayedExpansion\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"${exe}" "${script}" %*\r\nexit /b %errorlevel%\r\n`;
  }
  const quote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${quote(executablePath)} ${quote(scriptPath)} "$@"\n`;
}

/** 默认注册表实现 */
function createRegistry(): RelayNativeHostRegistry {
  const run = (args: string[]): Promise<boolean> =>
    new Promise((resolve) => {
      execFile('reg', args, { windowsHide: true, encoding: 'utf8' }, (error) => {
        resolve(!error);
      });
    });
  return {
    write: (browser, manifestPath) =>
      run(['add', RELAY_NATIVE_HOST_REGISTRY_KEYS[browser], '/ve', '/t', 'REG_SZ', '/d', manifestPath, '/f']),
    delete: (browser) => run(['delete', RELAY_NATIVE_HOST_REGISTRY_KEYS[browser], '/f']),
  };
}

/** 解析平台默认目录 */
function resolvePlatformDirs(input: RelayNativeHostPathInput): {
  platform: NodeJS.Platform;
  home: string;
  configHome: string;
  installDir: string;
} {
  const platform = input.platform ?? process.platform;
  const home = input.home ?? process.env.HOME ?? process.env.USERPROFILE ?? '';
  const configHome =
    input.configHome ?? process.env.XDG_CONFIG_HOME ?? (home ? path.join(home, '.config') : '');
  const installDir = input.installDir ?? path.join(home, BROWSER_RELAY_NATIVE_HOST_DIR);
  return { platform, home, configHome, installDir };
}

/** 安装原生消息主机 */
export async function installRelayNativeHost(
  input: InstallRelayNativeHostInput,
): Promise<InstallRelayNativeHostResult> {
  const { platform, home, configHome, installDir } = resolvePlatformDirs(input);
  if (!home || !installDir) {
    return { ok: false, installed: [], reason: 'missing-home' };
  }
  const chromiumIds = normalizeExtensionIds('chrome', input.chromiumExtensionIds);
  const firefoxIds = normalizeExtensionIds('firefox', input.firefoxExtensionIds ?? []);
  if (chromiumIds.length === 0 && firefoxIds.length === 0) {
    return { ok: false, installed: [], reason: 'missing-extension-id' };
  }

  const sourceDir = input.sourceDir;
  if (!sourceDir) {
    return { ok: false, installed: [], reason: 'missing-source-dir' };
  }
  try {
    await fsp.access(path.join(sourceDir, RELAY_NATIVE_HOST_SCRIPT));
    await fsp.access(path.join(sourceDir, RELAY_NATIVE_HOST_CORE));
  } catch {
    return { ok: false, installed: [], reason: 'missing-host-script' };
  }

  await fsp.mkdir(installDir, { recursive: true });
  const installedScript = path.join(installDir, RELAY_NATIVE_HOST_SCRIPT);
  await fsp.copyFile(path.join(sourceDir, RELAY_NATIVE_HOST_SCRIPT), installedScript);
  await fsp.copyFile(
    path.join(sourceDir, RELAY_NATIVE_HOST_CORE),
    path.join(installDir, RELAY_NATIVE_HOST_CORE),
  );

  const executablePath = input.executablePath ?? process.execPath;
  const launcherPath = path.join(installDir, resolveLauncherName(platform));
  await fsp.writeFile(
    launcherPath,
    buildRelayNativeHostLauncher(platform, executablePath, installedScript),
    'utf8',
  );
  if (platform !== 'win32') {
    await fsp.chmod(launcherPath, 0o755);
  }

  const manifestPaths = resolveRelayNativeHostManifestPaths({
    platform,
    installDir,
    home,
    configHome,
  });
  const registry = input.registry ?? createRegistry();
  const installed: RelayNativeHostBrowser[] = [];
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const ids = browser === 'firefox' ? firefoxIds : chromiumIds;
    if (ids.length === 0) {
      continue;
    }
    const manifest = buildRelayNativeHostManifest({ browser, launcherPath, extensionIds: ids });
    const manifestPath = manifestPaths[browser];
    await fsp.mkdir(path.dirname(manifestPath), { recursive: true });
    await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    if (platform === 'win32') {
      if (await registry.write(browser, manifestPath)) {
        installed.push(browser);
      }
      continue;
    }
    installed.push(browser);
  }

  return {
    ok: installed.length > 0,
    installed,
    ...(installed.length > 0 ? {} : { reason: 'registry-write-failed' }),
    ...(platform === 'win32'
      ? { warnings: ['Windows 上的 Chrome/Edge 对原生主机启动器要求可执行文件，命令脚本可能被拒绝；如无法连接请改用打包的可执行启动器。'] }
      : {}),
  };
}

/** 卸载原生消息主机 */
export async function uninstallRelayNativeHost(input: {
  platform?: NodeJS.Platform;
  home?: string;
  configHome?: string;
  installDir?: string;
  registry?: RelayNativeHostRegistry;
}): Promise<{ ok: boolean; removed: RelayNativeHostBrowser[] }> {
  const { platform, home, configHome, installDir } = resolvePlatformDirs(input);
  const registry = input.registry ?? createRegistry();
  const manifestPaths = resolveRelayNativeHostManifestPaths({
    platform,
    installDir,
    home,
    configHome,
  });
  const removed: RelayNativeHostBrowser[] = [];
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const manifestPath = manifestPaths[browser];
    const existed = await fsp
      .access(manifestPath)
      .then(() => true)
      .catch(() => false);
    if (platform === 'win32') {
      await registry.delete(browser).catch(() => false);
    }
    await fsp.rm(manifestPath, { force: true });
    if (existed) {
      removed.push(browser);
    }
  }
  await fsp.rm(installDir, { recursive: true, force: true });
  return { ok: true, removed };
}
