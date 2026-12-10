// info Browser Relay v2 安装与回滚：side panel 扩展原子写入、版本戳、备份与旧 popup 识别
// info 安装目录与旧扩展目录彼此隔离，写盘失败会回滚到上一份备份

import { access, cp, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  readRelayExtensionStamp,
  stampRelayExtensionScript,
  type RelayExtensionStamp,
} from './protocol';
import {
  buildLegacyPopupMigrationNotice,
  isLegacyPopupManifest,
  stampRelayManifest,
  validateRelayManifest,
  type LegacyPopupMigrationNotice,
  type RelayManifestValidation,
} from './manifest';
import {
  rollbackRelayNativeHost,
  upgradeRelayNativeHost,
  type RollbackRelayNativeHostInput,
  type RollbackRelayNativeHostResult,
  type UpgradeRelayNativeHostInput,
  type UpgradeRelayNativeHostResult,
} from './nativeHost';
import { BROWSER_RELAY_EXTENSION_DIR_NAME } from '../../../../../../shared/ide/browserRelay';

/** v2 合并扩展安装子目录（与下载中心共用同一有效路径） */
export const BROWSER_RELAY_V2_EXTENSION_DIR = BROWSER_RELAY_EXTENSION_DIR_NAME;

/** v2 扩展备份子目录（相对 userData） */
export const BROWSER_RELAY_V2_BACKUP_DIR = path.join('browser-relay', 'v2-backups');

/** 安装信息文件名 */
export const BROWSER_RELAY_V2_INSTALL_FILE = 'install.json';

/** 扩展后台脚本候选路径 */
const BACKGROUND_CANDIDATES = ['background.js', 'src/background.js'] as const;

/** 已安装 v2 扩展信息 */
export interface InstalledV2ExtensionInfo {
  /** 是否已安装 */
  installed: boolean;
  /** 安装目录 */
  dir: string;
  /** 生效版本（脚本戳优先，其次清单） */
  version?: string;
  /** 脚本版本戳 */
  scriptVersion?: string;
  /** 构建标识 */
  build?: string;
  /** 清单校验结果 */
  validation?: RelayManifestValidation;
  /** 安装时间 */
  installedAt?: number;
}

/** v2 安装参数 */
export interface InstallV2ExtensionInput {
  /** 源目录 */
  sourceDir: string;
  /** 目标目录 */
  targetDir: string;
  /** 引擎版本 */
  engineVersion: string;
  /** 构建标识，缺省与引擎版本一致 */
  build?: string;
  /** 备份根目录，缺省按目标目录推导 */
  backupRoot?: string;
  /** 当前时间源 */
  now?: () => number;
}

/** 安装结果 */
export interface InstallV2ExtensionResult extends InstalledV2ExtensionInfo {
  /** 是否写入成功 */
  ok: boolean;
  /** 回滚备份目录（存在时） */
  backupDir?: string;
  /** 失败原因 */
  error?: string;
}

/** 回滚结果 */
export interface RollbackV2ExtensionResult extends InstalledV2ExtensionInfo {
  /** 是否回滚成功 */
  ok: boolean;
  /** 恢复的备份目录 */
  restoredFrom?: string;
  /** 失败原因 */
  error?: string;
}

/** 解析 v2 扩展安装路径 */
export function resolveV2ExtensionPaths(userDataDir: string): {
  targetDir: string;
  backupRoot: string;
} {
  return {
    targetDir: path.join(userDataDir, BROWSER_RELAY_V2_EXTENSION_DIR),
    backupRoot: path.join(userDataDir, BROWSER_RELAY_V2_BACKUP_DIR),
  };
}

/** 判断路径是否存在 */
async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

/** 判断条目是否会被浏览器拒绝加载（下划线前缀保留名或测试文件） */
function isNonLoadableExtensionEntry(target: string): boolean {
  const base = path.basename(target);
  // info Chrome 保留以下划线开头的文件名/目录名，_locales/_metadata 为允许的例外
  if (base === '_locales' || base === '_metadata') {
    return false;
  }
  if (base.startsWith('_')) {
    return true;
  }
  if (base === '.DS_Store' || base === 'Thumbs.db') {
    return true;
  }
  return /\.(test|spec)\.[cm]?[jt]sx?$/i.test(base);
}

/** 复制扩展目录时跳过浏览器不可加载的条目 */
function copyExtensionFilter(source: string): boolean {
  return !isNonLoadableExtensionEntry(source);
}

/**
 * 清除已安装扩展目录中浏览器拒绝加载的条目（下划线保留名、测试文件等）。
 * info 已存在污染目录（如历史版本带入 __tests__）时可原地自愈，返回被移除的相对路径。
 */
export async function purgeNonLoadableExtensionEntries(dir: string): Promise<string[]> {
  const removed: string[] = [];
  const walk = async (current: string): Promise<void> => {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (isNonLoadableExtensionEntry(full)) {
        await rm(full, { recursive: true, force: true });
        removed.push(path.relative(dir, full));
        continue;
      }
      if (entry.isDirectory()) {
        await walk(full);
      }
    }
  };
  await walk(dir);
  return removed;
}

/** 从候选路径中挑选第一个存在的文件 */
async function pickExistingRelative(dir: string, candidates: readonly string[]): Promise<string | undefined> {
  for (const relative of candidates) {
    if (await pathExists(path.join(dir, relative))) {
      return relative;
    }
  }
  return undefined;
}

/** 读取清单对象 */
async function readManifest(dir: string): Promise<{ raw: string; value: unknown } | null> {
  try {
    const raw = await readFile(path.join(dir, 'manifest.json'), 'utf8');
    return { raw, value: JSON.parse(raw) as unknown };
  } catch {
    return null;
  }
}

/** 读取 v2 扩展安装信息 */
export async function readInstalledV2Extension(dir: string): Promise<InstalledV2ExtensionInfo> {
  const manifest = await readManifest(dir);
  if (!manifest) {
    return { installed: false, dir };
  }
  const validation = validateRelayManifest(manifest.value);
  let stamp: RelayExtensionStamp | null = null;
  const backgroundRelative = await pickExistingRelative(dir, BACKGROUND_CANDIDATES);
  if (backgroundRelative) {
    try {
      stamp = readRelayExtensionStamp(await readFile(path.join(dir, backgroundRelative), 'utf8'));
    } catch {
      stamp = null;
    }
  }
  let installedAt: number | undefined;
  try {
    const installInfo: unknown = JSON.parse(
      await readFile(path.join(dir, BROWSER_RELAY_V2_INSTALL_FILE), 'utf8'),
    );
    if (installInfo && typeof installInfo === 'object' && !Array.isArray(installInfo)) {
      const value = (installInfo as Record<string, unknown>).installedAt;
      installedAt = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    }
  } catch {
    installedAt = undefined;
  }
  const manifestVersion = readManifestVersion(manifest.value);
  const effectiveVersion = stamp?.ompVersion ?? manifestVersion;
  return {
    installed: true,
    dir,
    ...(effectiveVersion ? { version: effectiveVersion } : {}),
    ...(stamp?.ompVersion ? { scriptVersion: stamp.ompVersion } : {}),
    ...(stamp?.ompBuild ? { build: stamp.ompBuild } : {}),
    validation,
    ...(installedAt === undefined ? {} : { installedAt }),
  };
}

/** 读取清单 version_name（其次 version） */
function readManifestVersion(manifest: unknown): string | undefined {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return undefined;
  }
  const record = manifest as Record<string, unknown>;
  const versionName = record.version_name;
  if (typeof versionName === 'string' && versionName.trim().length > 0) {
    return versionName.trim();
  }
  const version = record.version;
  return typeof version === 'string' && version.trim().length > 0 ? version.trim() : undefined;
}

/** 生成备份目录名（按时间可排序） */
function buildBackupName(timestamp: number): string {
  return `${String(timestamp).padStart(14, '0')}-${randomUUID().slice(0, 8)}`;
}

/** 把目录移动到备份区；跨设备失败时退化为复制后删除 */
async function moveToBackup(source: string, backupRoot: string, backupName: string): Promise<string> {
  await mkdir(backupRoot, { recursive: true });
  const destination = path.join(backupRoot, backupName);
  try {
    await rename(source, destination);
  } catch {
    await cp(source, destination, { recursive: true });
    await rm(source, { recursive: true, force: true });
  }
  return destination;
}

/** 安装 v2 side panel 扩展 */
export async function installV2Extension(input: InstallV2ExtensionInput): Promise<InstallV2ExtensionResult> {
  const { sourceDir, targetDir, engineVersion } = input;
  const build = input.build ?? engineVersion;
  const now = input.now ?? Date.now;
  if (!engineVersion) {
    return { ok: false, installed: false, dir: targetDir, error: '引擎版本缺失' };
  }

  const sourceManifest = await readManifest(sourceDir);
  if (!sourceManifest) {
    return { ok: false, installed: false, dir: targetDir, error: `扩展资源缺失清单: ${sourceDir}` };
  }
  const validation = validateRelayManifest(sourceManifest.value);
  if (!validation.valid || !validation.sidePanel) {
    return {
      ok: false,
      installed: false,
      dir: targetDir,
      validation,
      error: `扩展清单不是合法 side panel 结构: ${validation.errors.join('; ')}`,
    };
  }

  const parentDir = path.dirname(targetDir);
  const backupRoot =
    input.backupRoot ?? path.join(path.dirname(parentDir), 'v2-backups');
  const stagingDir = `${targetDir}.staging-${randomUUID()}`;
  const timestamp = now();
  let backupDir: string | undefined;

  try {
    await rm(stagingDir, { recursive: true, force: true });
    // info 过滤下划线保留名与测试文件，避免浏览器报“文件名以下划线开头被系统保留”
    await cp(sourceDir, stagingDir, { recursive: true, filter: copyExtensionFilter });

    const stampedManifest = stampRelayManifest(sourceManifest.value, engineVersion);
    await writeFile(
      path.join(stagingDir, 'manifest.json'),
      `${JSON.stringify(stampedManifest, null, '\t')}\n`,
      'utf8',
    );

    const backgroundRelative = await pickExistingRelative(stagingDir, BACKGROUND_CANDIDATES);
    if (backgroundRelative) {
      const backgroundPath = path.join(stagingDir, backgroundRelative);
      const script = await readFile(backgroundPath, 'utf8');
      await writeFile(backgroundPath, stampRelayExtensionScript(script, engineVersion, build), 'utf8');
    }

    await writeFile(
      path.join(stagingDir, BROWSER_RELAY_V2_INSTALL_FILE),
      `${JSON.stringify({ version: engineVersion, build, installedAt: timestamp }, null, 2)}\n`,
      'utf8',
    );

    if (await pathExists(targetDir)) {
      backupDir = await moveToBackup(targetDir, backupRoot, buildBackupName(timestamp));
    }
    await mkdir(parentDir, { recursive: true });
    await rename(stagingDir, targetDir);
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true });
    const previousBackup = backupDir;
    if (previousBackup) {
      await rename(previousBackup, targetDir).catch(async () => {
        await cp(previousBackup, targetDir, { recursive: true }).catch(() => undefined);
      });
    }
    return {
      ok: false,
      installed: false,
      dir: targetDir,
      validation,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  const info = await readInstalledV2Extension(targetDir);
  return {
    ...info,
    ok: true,
    ...(backupDir ? { backupDir } : {}),
  };
}

/** 列出备份目录（按名称倒序，最新在前） */
export async function listV2ExtensionBackups(backupRoot: string): Promise<string[]> {
  try {
    const entries = await readdir(backupRoot, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(backupRoot, entry.name))
      .sort((left, right) => right.localeCompare(left));
  } catch {
    return [];
  }
}

/** 回滚到最近一次备份 */
export async function rollbackV2Extension(input: {
  targetDir: string;
  backupRoot: string;
}): Promise<RollbackV2ExtensionResult> {
  const backups = await listV2ExtensionBackups(input.backupRoot);
  if (backups.length === 0) {
    return { ok: false, installed: false, dir: input.targetDir, error: '没有可用的回滚备份' };
  }
  const restoredFrom = backups[0];
  const stagedRestore = `${input.targetDir}.restore-${randomUUID()}`;
  try {
    await cp(restoredFrom, stagedRestore, { recursive: true });
    await rm(input.targetDir, { recursive: true, force: true });
    await rename(stagedRestore, input.targetDir);
  } catch (error) {
    await rm(stagedRestore, { recursive: true, force: true });
    return {
      ok: false,
      installed: false,
      dir: input.targetDir,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const info = await readInstalledV2Extension(input.targetDir);
  return { ...info, ok: true, restoredFrom };
}

/** 读取旧 popup 扩展安装信息 */
export async function readLegacyPopupInstall(dir: string): Promise<{
  installed: boolean;
  dir: string;
  manifest?: unknown;
}> {
  const manifest = await readManifest(dir);
  if (!manifest) {
    return { installed: false, dir };
  }
  return { installed: true, dir, manifest: manifest.value };
}

/** 构造旧 popup 到 side panel 的迁移提示 */
export async function buildMigrationNotice(input: {
  legacyDir: string;
  targetDir: string;
  sidePanelInstalled: boolean;
}): Promise<LegacyPopupMigrationNotice> {
  const legacy = await readLegacyPopupInstall(input.legacyDir);
  const legacyPopupInstalled = legacy.installed && isLegacyPopupManifest(legacy.manifest);
  return buildLegacyPopupMigrationNotice({
    legacyPopupInstalled,
    sidePanelInstalled: input.sidePanelInstalled,
    legacyDir: input.legacyDir,
    targetDir: input.targetDir,
  });
}

/** 组合升级参数 */
export interface UpgradeV2BrowserRelayInput {
  /** side panel 扩展安装参数 */
  extension: InstallV2ExtensionInput;
  /** 原生主机升级参数 */
  nativeHost: UpgradeRelayNativeHostInput;
}

/** 组合升级结果 */
export interface UpgradeV2BrowserRelayResult {
  /** 是否全部成功 */
  ok: boolean;
  /** 扩展升级结果 */
  extension?: InstallV2ExtensionResult;
  /** 原生主机升级结果 */
  nativeHost?: UpgradeRelayNativeHostResult;
  /** 失败原因 */
  reason?: string;
}

/** 组合回滚参数 */
export interface RollbackV2BrowserRelayInput {
  /** side panel 扩展回滚参数 */
  extension: {
    /** 扩展安装目录 */
    targetDir: string;
    /** 扩展备份根目录 */
    backupRoot: string;
  };
  /** 原生主机回滚参数 */
  nativeHost: RollbackRelayNativeHostInput;
}

/** 组合回滚结果 */
export interface RollbackV2BrowserRelayResult {
  /** 扩展回滚结果 */
  extension: RollbackV2ExtensionResult;
  /** 原生主机回滚结果 */
  nativeHost: RollbackRelayNativeHostResult;
  /** 是否全部成功 */
  ok: boolean;
}

/** 升级 side panel 扩展与原生主机，原生主机失败时回滚扩展 */
export async function upgradeV2BrowserRelay(
  input: UpgradeV2BrowserRelayInput,
): Promise<UpgradeV2BrowserRelayResult> {
  const extension = await installV2Extension(input.extension);
  if (!extension.ok) {
    return { ok: false, extension, reason: 'extension-install-failed' };
  }
  const nativeHost = await upgradeRelayNativeHost(input.nativeHost);
  if (!nativeHost.ok) {
    const extensionRollback = await rollbackV2Extension({
      targetDir: input.extension.targetDir,
      backupRoot: input.extension.backupRoot ?? path.join(path.dirname(path.dirname(input.extension.targetDir)), 'v2-backups'),
    });
    return {
      ok: false,
      extension: extensionRollback,
      nativeHost,
      reason: 'native-host-upgrade-failed',
    };
  }
  return { ok: true, extension, nativeHost };
}

/** 同时回滚 side panel 扩展与原生主机 */
export async function rollbackV2BrowserRelay(
  input: RollbackV2BrowserRelayInput,
): Promise<RollbackV2BrowserRelayResult> {
  const nativeHost = await rollbackRelayNativeHost(input.nativeHost);
  const extension = await rollbackV2Extension(input.extension);
  return {
    extension,
    nativeHost,
    ok: extension.ok && nativeHost.ok,
  };
}
