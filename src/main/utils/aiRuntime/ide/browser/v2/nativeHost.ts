// info Browser Relay v2 原生消息主机：清单生成、跨平台注册、启动器与 relay 发现文件
// info 扩展只通过原生消息连接，relay 端点由应用写入发现文件，扩展侧不再配置固定端口

import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import path from 'node:path';

import { isBrowserTargetIdentity, type BrowserTargetIdentity } from '../browserTargetIdentity';
import {
  BROWSER_RELAY_NATIVE_HOST_NAME,
  NATIVE_HOST_PROTOCOL_VERSION,
} from './protocol';
import {
  buildRelayNativeHostLauncher,
  buildRelayNativeHostLauncherConfig,
  planRelayNativeHostLauncher,
  RELAY_NATIVE_HOST_CMD_LAUNCHER,
  RELAY_NATIVE_HOST_CMD_WARNING,
  RELAY_NATIVE_HOST_LAUNCHER_CONFIG,
  RELAY_NATIVE_HOST_SH_LAUNCHER,
  type RelayNativeHostLauncherKind,
  type RelayNativeHostLauncherPlan,
} from './nativeHostLauncher';

export {
  buildRelayNativeHostLauncher,
  buildRelayNativeHostLauncherConfig,
  RELAY_NATIVE_HOST_CMD_LAUNCHER,
  RELAY_NATIVE_HOST_CMD_WARNING,
  RELAY_NATIVE_HOST_EXE_LAUNCHER,
  RELAY_NATIVE_HOST_LAUNCHER_CONFIG,
  RELAY_NATIVE_HOST_SH_LAUNCHER,
  resolveRelayNativeHostExeLauncherCandidates,
  type RelayNativeHostLauncherKind,
  type RelayNativeHostLauncherPlan,
} from './nativeHostLauncher';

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

/** 原生主机默认启动器文件名 */
export const RELAY_NATIVE_HOST_LAUNCHER = {
  win32: RELAY_NATIVE_HOST_CMD_LAUNCHER,
  darwin: RELAY_NATIVE_HOST_SH_LAUNCHER,
  linux: RELAY_NATIVE_HOST_SH_LAUNCHER,
} as const;

/** 原生主机备份目录名 */
export const BROWSER_RELAY_NATIVE_HOST_BACKUP_DIR = 'native-host-backups';

/** 备份中的清单快照子目录 */
const RELAY_BACKUP_MANIFEST_DIR = '.manifests';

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
  /** 本机受保护的目标凭证（可选，供原生主机校验目标扩展） */
  targetBinding?: string;
  /** 目标身份（可选，仅保存在受信主进程与原生主机链路） */
  targetIdentity?: BrowserTargetIdentity;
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
  /** 目标架构 */
  arch?: string;
  /** 注册表依赖 */
  registry?: RelayNativeHostRegistry;
}

/** 原生主机安装结果 */
export interface InstallRelayNativeHostResult {
  /** 是否成功 */
  ok: boolean;
  /** 已安装浏览器 */
  installed: RelayNativeHostBrowser[];
  /** 启动器类型 */
  launcherKind?: RelayNativeHostLauncherKind;
  /** 启动器路径 */
  launcherPath?: string;
  /** 失败原因 */
  reason?: string;
  /** 警告信息 */
  warnings?: string[];
}

/** 原生主机升级参数 */
export interface UpgradeRelayNativeHostInput extends RelayNativeHostPathInput {
  /** 脚本源目录 */
  sourceDir: string;
  /** Chromium 扩展标识，缺省保留现有清单 */
  chromiumExtensionIds?: string[];
  /** Firefox 扩展标识，缺省保留现有清单 */
  firefoxExtensionIds?: string[];
  /** 启动器使用的可执行文件 */
  executablePath?: string;
  /** 目标架构 */
  arch?: string;
  /** 备份根目录，缺省按安装目录推导 */
  backupRoot?: string;
  /** 注册表依赖 */
  registry?: RelayNativeHostRegistry;
  /** 当前时间源 */
  now?: () => number;
}

/** 原生主机升级结果 */
export interface UpgradeRelayNativeHostResult {
  /** 是否成功 */
  ok: boolean;
  /** 已升级浏览器 */
  upgraded: RelayNativeHostBrowser[];
  /** 备份目录 */
  backupDir?: string;
  /** 启动器类型 */
  launcherKind?: RelayNativeHostLauncherKind;
  /** 失败原因 */
  reason?: string;
  /** 警告信息 */
  warnings?: string[];
}

/** 原生主机回滚参数 */
export interface RollbackRelayNativeHostInput extends RelayNativeHostPathInput {
  /** 备份根目录，缺省按安装目录推导 */
  backupRoot?: string;
  /** 注册表依赖 */
  registry?: RelayNativeHostRegistry;
}

/** 原生主机回滚结果 */
export interface RollbackRelayNativeHostResult {
  /** 是否成功 */
  ok: boolean;
  /** 已恢复浏览器 */
  restored: RelayNativeHostBrowser[];
  /** 恢复来源 */
  restoredFrom?: string;
  /** 失败原因 */
  reason?: string;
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
  targetBinding?: string;
  targetIdentity?: BrowserTargetIdentity;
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
    ...(input.targetBinding ? { targetBinding: input.targetBinding } : {}),
    ...(input.targetIdentity ? { targetIdentity: input.targetIdentity } : {}),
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
  const targetBinding = record.targetBinding;
  const targetIdentity = record.targetIdentity;
  const isTargetIdentity = isBrowserTargetIdentity(targetIdentity);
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
    info: {
      protocolVersion,
      port,
      token,
      pid,
      updatedAt,
      ...(typeof targetBinding === 'string' && targetBinding.length > 0 ? { targetBinding } : {}),
      ...(isTargetIdentity ? { targetIdentity } : {}),
    },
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

/** 判断路径是否存在 */
async function relayPathExists(target: string): Promise<boolean> {
  try {
    await fsp.access(target);
    return true;
  } catch {
    return false;
  }
}

/** 注册表写入失败错误 */
class RelayRegistryWriteError extends Error {
  /** 固定错误标识 */
  readonly code = 'registry-write-failed';
}

/** 把当前安装目录移动到备份区 */
async function moveToRelayBackup(source: string, backupRoot: string, name: string): Promise<string> {
  await fsp.mkdir(backupRoot, { recursive: true });
  const destination = path.join(backupRoot, name);
  try {
    await fsp.rename(source, destination);
  } catch {
    await fsp.cp(source, destination, { recursive: true });
    await fsp.rm(source, { recursive: true, force: true });
  }
  return destination;
}

/** 恢复备份到安装目录 */
async function restoreRelayBackup(backupDir: string, installDir: string): Promise<void> {
  await fsp.rm(installDir, { recursive: true, force: true });
  await fsp.cp(backupDir, installDir, { recursive: true });
}

/** 清单快照 */
interface RelayManifestSnapshot {
  /** 浏览器 */
  browser: RelayNativeHostBrowser;
  /** 清单内容 */
  content: string;
}

/** 读取 Windows 以外平台的清单快照 */
async function snapshotRelayManifests(
  platform: NodeJS.Platform,
  manifestPaths: Record<RelayNativeHostBrowser, string>,
): Promise<RelayManifestSnapshot[]> {
  if (platform === 'win32') {
    return [];
  }
  const snapshots: RelayManifestSnapshot[] = [];
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    try {
      snapshots.push({
        browser,
        content: await fsp.readFile(manifestPaths[browser], 'utf8'),
      });
    } catch {
      continue;
    }
  }
  return snapshots;
}

/** 把清单快照写入备份目录 */
async function storeRelayManifestSnapshots(
  platform: NodeJS.Platform,
  backupDir: string,
  snapshots: RelayManifestSnapshot[],
): Promise<void> {
  if (platform === 'win32' || snapshots.length === 0) {
    return;
  }
  const snapshotDir = path.join(backupDir, RELAY_BACKUP_MANIFEST_DIR);
  await fsp.mkdir(snapshotDir, { recursive: true });
  for (const snapshot of snapshots) {
    await fsp.writeFile(path.join(snapshotDir, `${snapshot.browser}.json`), snapshot.content, 'utf8');
  }
}

/** 从备份目录恢复清单快照 */
async function restoreRelayManifestSnapshots(
  platform: NodeJS.Platform,
  backupDir: string,
  manifestPaths: Record<RelayNativeHostBrowser, string>,
): Promise<void> {
  if (platform === 'win32') {
    return;
  }
  const snapshotDir = path.join(backupDir, RELAY_BACKUP_MANIFEST_DIR);
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    try {
      const content = await fsp.readFile(path.join(snapshotDir, `${browser}.json`), 'utf8');
      await fsp.mkdir(path.dirname(manifestPaths[browser]), { recursive: true });
      await fsp.writeFile(manifestPaths[browser], content, 'utf8');
    } catch {
      continue;
    }
  }
}

/** 生成备份目录名 */
function buildRelayBackupName(timestamp: number): string {
  return `${String(timestamp).padStart(14, '0')}-${randomUUID().slice(0, 8)}`;
}

/** 解析备份根目录 */
function resolveRelayBackupRoot(installDir: string, backupRoot?: string): string {
  return backupRoot ?? path.join(path.dirname(installDir), BROWSER_RELAY_NATIVE_HOST_BACKUP_DIR);
}

/** 列出备份目录（最新在前） */
export async function listRelayNativeHostBackups(backupRoot: string): Promise<string[]> {
  try {
    const entries = await fsp.readdir(backupRoot, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(backupRoot, entry.name))
      .sort((left, right) => right.localeCompare(left));
  } catch {
    return [];
  }
}

/** 读取清单中的扩展标识 */
function readManifestExtensionIds(
  browser: RelayNativeHostBrowser,
  manifest: RelayNativeHostManifest,
): string[] {
  if (browser === 'firefox') {
    return (manifest.allowed_extensions ?? []).filter((value) => typeof value === 'string');
  }
  return (manifest.allowed_origins ?? [])
    .map((origin) => /^chrome-extension:\/\/([a-p]{32})\/$/.exec(origin)?.[1])
    .filter((value): value is string => Boolean(value));
}

/** 读取已安装清单的扩展标识 */
async function readInstalledManifestIds(
  browser: RelayNativeHostBrowser,
  manifestPath: string,
): Promise<string[] | null> {
  try {
    const parsed: unknown = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return readManifestExtensionIds(browser, parsed as RelayNativeHostManifest);
  } catch {
    return null;
  }
}

/** 布局写入参数 */
interface ApplyRelayLayoutInput {
  /** 目标平台 */
  platform: NodeJS.Platform;
  /** 安装目录 */
  installDir: string;
  /** 脚本源目录 */
  sourceDir: string;
  /** 启动器可执行文件 */
  executablePath: string;
  /** 目标架构 */
  arch?: string;
  /** 注册表依赖 */
  registry: RelayNativeHostRegistry;
  /** 清单扩展标识，null 表示跳过该浏览器 */
  extensionIds: Record<RelayNativeHostBrowser, string[] | null>;
  /** 清单路径 */
  manifestPaths: Record<RelayNativeHostBrowser, string>;
  /** 注册表写入失败是否抛错 */
  throwOnRegistryFailure: boolean;
}

/** 布局写入结果 */
interface ApplyRelayLayoutResult {
  /** 启动器路径 */
  launcherPath: string;
  /** 启动器类型 */
  launcherKind: RelayNativeHostLauncherKind;
  /** 已写入浏览器 */
  applied: RelayNativeHostBrowser[];
  /** 警告信息 */
  warnings: string[];
}

/** 写入启动器（可执行文件或脚本） */
async function writeRelayLauncher(input: {
  platform: NodeJS.Platform;
  installDir: string;
  sourceDir: string;
  arch?: string;
  executablePath: string;
  scriptPath: string;
}): Promise<{ launcherPath: string; plan: RelayNativeHostLauncherPlan; warnings: string[] }> {
  const plan = await planRelayNativeHostLauncher({
    platform: input.platform,
    sourceDir: input.sourceDir,
    arch: input.arch,
  });
  const launcherPath = path.join(input.installDir, plan.filename);
  if (plan.kind === 'exe') {
    if (!plan.bundledExePath) {
      throw new Error('missing-exe-launcher');
    }
    await fsp.copyFile(plan.bundledExePath, launcherPath);
    await fsp.writeFile(
      path.join(input.installDir, RELAY_NATIVE_HOST_LAUNCHER_CONFIG),
      buildRelayNativeHostLauncherConfig({ executablePath: input.executablePath }),
      'utf8',
    );
    return { launcherPath, plan, warnings: [] };
  }
  await fsp.writeFile(
    launcherPath,
    buildRelayNativeHostLauncher(input.platform, input.executablePath, input.scriptPath),
    'utf8',
  );
  if (input.platform !== 'win32') {
    await fsp.chmod(launcherPath, 0o755);
  }
  return {
    launcherPath,
    plan,
    warnings: plan.kind === 'cmd' ? [RELAY_NATIVE_HOST_CMD_WARNING] : [],
  };
}

/** 应用原生主机布局（脚本、启动器与清单） */
async function applyRelayLayout(input: ApplyRelayLayoutInput): Promise<ApplyRelayLayoutResult> {
  await fsp.mkdir(input.installDir, { recursive: true });
  const installedScript = path.join(input.installDir, RELAY_NATIVE_HOST_SCRIPT);
  await fsp.copyFile(path.join(input.sourceDir, RELAY_NATIVE_HOST_SCRIPT), installedScript);
  await fsp.copyFile(
    path.join(input.sourceDir, RELAY_NATIVE_HOST_CORE),
    path.join(input.installDir, RELAY_NATIVE_HOST_CORE),
  );
  const launcher = await writeRelayLauncher({
    platform: input.platform,
    installDir: input.installDir,
    sourceDir: input.sourceDir,
    arch: input.arch,
    executablePath: input.executablePath,
    scriptPath: installedScript,
  });
  const applied: RelayNativeHostBrowser[] = [];
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const ids = input.extensionIds[browser];
    if (!ids || ids.length === 0) {
      continue;
    }
    const manifest = buildRelayNativeHostManifest({
      browser,
      launcherPath: launcher.launcherPath,
      extensionIds: ids,
    });
    const manifestPath = input.manifestPaths[browser];
    await fsp.mkdir(path.dirname(manifestPath), { recursive: true });
    await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    if (input.platform === 'win32') {
      if (!(await input.registry.write(browser, manifestPath))) {
        if (input.throwOnRegistryFailure) {
          throw new RelayRegistryWriteError('registry-write-failed');
        }
        continue;
      }
    }
    applied.push(browser);
  }
  return {
    launcherPath: launcher.launcherPath,
    launcherKind: launcher.plan.kind,
    applied,
    warnings: launcher.warnings,
  };
}

/** 安装原生消息主机 */
export async function installRelayNativeHost(
  input: InstallRelayNativeHostInput,
): Promise<InstallRelayNativeHostResult> {
  const { platform, home, configHome, installDir } = resolvePlatformDirs(input);
  if (!home || !installDir) {
    return { ok: false, installed: [], reason: 'missing-home' };
  }
  let chromiumIds: string[];
  let firefoxIds: string[];
  try {
    chromiumIds = normalizeExtensionIds('chrome', input.chromiumExtensionIds);
    firefoxIds = normalizeExtensionIds('firefox', input.firefoxExtensionIds ?? []);
  } catch (error) {
    return { ok: false, installed: [], reason: relayErrorMessage(error) };
  }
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
  const layout = await applyRelayLayout({
    platform,
    installDir,
    sourceDir,
    executablePath: input.executablePath ?? process.execPath,
    arch: input.arch,
    registry: input.registry ?? createRegistry(),
    extensionIds: {
      chrome: chromiumIds,
      edge: chromiumIds,
      firefox: firefoxIds,
    },
    manifestPaths: resolveRelayNativeHostManifestPaths({ platform, installDir, home, configHome }),
    throwOnRegistryFailure: false,
  });
  return {
    ok: layout.applied.length > 0,
    installed: layout.applied,
    launcherKind: layout.launcherKind,
    launcherPath: layout.launcherPath,
    ...(layout.applied.length > 0 ? {} : { reason: 'registry-write-failed' }),
    ...(layout.warnings.length > 0 ? { warnings: layout.warnings } : {}),
  };
}

/** 升级原生消息主机：仅刷新已安装浏览器，写盘前先备份 */
export async function upgradeRelayNativeHost(
  input: UpgradeRelayNativeHostInput,
): Promise<UpgradeRelayNativeHostResult> {
  const { platform, home, configHome, installDir } = resolvePlatformDirs(input);
  if (!home || !installDir) {
    return { ok: false, upgraded: [], reason: 'missing-home' };
  }
  if (!(await relayPathExists(installDir))) {
    return { ok: false, upgraded: [], reason: 'not-installed' };
  }
  const manifestPaths = resolveRelayNativeHostManifestPaths({ platform, installDir, home, configHome });
  const currentIds = {} as Record<RelayNativeHostBrowser, string[] | null>;
  let installedCount = 0;
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    currentIds[browser] = await readInstalledManifestIds(browser, manifestPaths[browser]);
    if (currentIds[browser] !== null) {
      installedCount += 1;
    }
  }
  if (installedCount === 0) {
    return { ok: false, upgraded: [], reason: 'not-installed' };
  }
  try {
    await fsp.access(path.join(input.sourceDir, RELAY_NATIVE_HOST_SCRIPT));
    await fsp.access(path.join(input.sourceDir, RELAY_NATIVE_HOST_CORE));
  } catch {
    return { ok: false, upgraded: [], reason: 'missing-host-script' };
  }
  let chromiumIds: string[] | null = null;
  let firefoxIds: string[] | null = null;
  try {
    if (input.chromiumExtensionIds) {
      chromiumIds = normalizeExtensionIds('chrome', input.chromiumExtensionIds);
    }
    if (input.firefoxExtensionIds) {
      firefoxIds = normalizeExtensionIds('firefox', input.firefoxExtensionIds);
    }
  } catch (error) {
    return { ok: false, upgraded: [], reason: relayErrorMessage(error) };
  }
  const extensionIds = {} as Record<RelayNativeHostBrowser, string[] | null>;
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const provided = browser === 'firefox' ? firefoxIds : chromiumIds;
    extensionIds[browser] =
      currentIds[browser] === null
        ? null
        : provided && provided.length > 0
          ? provided
          : currentIds[browser];
  }
  const manifestSnapshots = await snapshotRelayManifests(platform, manifestPaths);
  const backupRoot = resolveRelayBackupRoot(installDir, input.backupRoot);
  const backupName = buildRelayBackupName((input.now ?? Date.now)());
  let backupDir: string;
  try {
    backupDir = await moveToRelayBackup(installDir, backupRoot, backupName);
    await storeRelayManifestSnapshots(platform, backupDir, manifestSnapshots);
  } catch (error) {
    return { ok: false, upgraded: [], reason: relayErrorMessage(error) };
  }
  try {
    const layout = await applyRelayLayout({
      platform,
      installDir,
      sourceDir: input.sourceDir,
      executablePath: input.executablePath ?? process.execPath,
      arch: input.arch,
      registry: input.registry ?? createRegistry(),
      extensionIds,
      manifestPaths,
      throwOnRegistryFailure: true,
    });
    return {
      ok: true,
      upgraded: layout.applied,
      backupDir,
      launcherKind: layout.launcherKind,
      ...(layout.warnings.length > 0 ? { warnings: layout.warnings } : {}),
    };
  } catch (error) {
    await restoreRelayBackup(backupDir, installDir);
    await restoreRelayManifestSnapshots(platform, backupDir, manifestPaths);
    return {
      ok: false,
      upgraded: [],
      backupDir,
      reason: error instanceof RelayRegistryWriteError ? error.code : relayErrorMessage(error),
    };
  }
}

/** 回滚原生消息主机到最近一次备份 */
export async function rollbackRelayNativeHost(
  input: RollbackRelayNativeHostInput,
): Promise<RollbackRelayNativeHostResult> {
  const { platform, home, configHome, installDir } = resolvePlatformDirs(input);
  if (!home || !installDir) {
    return { ok: false, restored: [], reason: 'missing-home' };
  }
  const backupRoot = resolveRelayBackupRoot(installDir, input.backupRoot);
  const backups = await listRelayNativeHostBackups(backupRoot);
  if (backups.length === 0) {
    return { ok: false, restored: [], reason: 'no-backup' };
  }
  const restoredFrom = backups[0];
  const manifestPaths = resolveRelayNativeHostManifestPaths({ platform, installDir, home, configHome });
  try {
    await restoreRelayBackup(restoredFrom, installDir);
    await restoreRelayManifestSnapshots(platform, restoredFrom, manifestPaths);
  } catch (error) {
    return { ok: false, restored: [], reason: relayErrorMessage(error) };
  }
  const registry = input.registry ?? createRegistry();
  const restored: RelayNativeHostBrowser[] = [];
  for (const browser of RELAY_NATIVE_HOST_BROWSERS) {
    const manifestPath = manifestPaths[browser];
    if (!(await relayPathExists(manifestPath))) {
      continue;
    }
    if (platform === 'win32') {
      await registry.write(browser, manifestPath).catch(() => false);
    }
    restored.push(browser);
  }
  return { ok: true, restored, restoredFrom };
}

/** 卸载原生消息主机 */
export async function uninstallRelayNativeHost(input: {
  platform?: NodeJS.Platform;
  home?: string;
  configHome?: string;
  installDir?: string;
  backupRoot?: string;
  removeBackups?: boolean;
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
    const existed = await relayPathExists(manifestPath);
    if (platform === 'win32') {
      await registry.delete(browser).catch(() => false);
    }
    await fsp.rm(manifestPath, { force: true });
    if (existed) {
      removed.push(browser);
    }
  }
  await fsp.rm(installDir, { recursive: true, force: true });
  if (input.removeBackups) {
    await fsp.rm(resolveRelayBackupRoot(installDir, input.backupRoot), { recursive: true, force: true });
  }
  return { ok: true, removed };
}

/** 提取错误信息 */
function relayErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
