/**
 * Shared OpenClaw Plugin Install Utilities
 *
 * Provides version-aware install/upgrade logic for bundled OpenClaw plugins
 * (DingTalk, WeCom, QQBot, Feishu, WeChat).  Used both at app startup (to auto-upgrade
 * stale plugins) and when a user configures a channel.
 */
import { app } from 'electron';
import path from 'node:path';
import {
  existsSync,
  cpSync,
  copyFileSync,
  statSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { readdir, stat, copyFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { logger } from './logger';
import { getOpenClawDir, getOpenClawResolvedDir } from './paths';
import { safeRmSync } from './safe-fs';
import {
  upsertPluginInstallRecordsIntoSqlite,
  removePluginInstallRecordsFromSqlite,
  ensureOpenClawStateDirExists,
} from './plugin-install-index';
import { mutateOpenClawConfig } from '../gateway/config-delivery';
import * as fsPromises from 'node:fs/promises';

function normalizeFsPathForWindows(filePath: string): string {
  if (process.platform !== 'win32') return filePath;
  if (!filePath) return filePath;
  if (filePath.startsWith('\\\\?\\')) return filePath;
  const windowsPath = filePath.replace(/\//g, '\\');
  if (!path.win32.isAbsolute(windowsPath)) return windowsPath;
  if (windowsPath.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${windowsPath.slice(2)}`;
  }
  return `\\\\?\\${windowsPath}`;
}

function fsPath(filePath: string): string {
  return normalizeFsPathForWindows(filePath);
}

/**
 * Unicode安全的递归目录复制
 * Node.js cpSync/cp 在 Windows 上遇到非ASCII字符（如中文用户名）路径时会崩溃
 * 参见: https://github.com/nodejs/node/issues/54476
 * Windows 上回退为手动递归遍历使用 copyFileSync，不受此 bug 影响
 */
export function cpSyncSafe(src: string, dest: string): void {
  if (process.platform !== 'win32') {
    cpSync(fsPath(src), fsPath(dest), { recursive: true, dereference: true });
    return;
  }
  _copyDirSyncRecursive(fsPath(src), fsPath(dest));
}

/** 同步递归复制目录（Windows 安全版本，逐文件 copyFileSync） */
function _copyDirSyncRecursive(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  const entries = readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcChild = join(src, entry.name);
    const destChild = join(dest, entry.name);
    const info = statSync(srcChild);
    if (info.isDirectory()) {
      _copyDirSyncRecursive(srcChild, destChild);
    } else {
      copyFileSync(srcChild, destChild);
    }
  }
}

/**
 * cpSyncSafe 的异步版本，供 fs/promises 场景使用
 */
export async function cpAsyncSafe(src: string, dest: string): Promise<void> {
  if (process.platform !== 'win32') {
    const cp = fsPromises.cp;
    await cp(fsPath(src), fsPath(dest), { recursive: true, dereference: true });
    return;
  }
  await _copyDirAsyncRecursive(fsPath(src), fsPath(dest));
}

/** 异步递归复制目录（Windows 安全版本，逐文件 copyFile） */
async function _copyDirAsyncRecursive(
  src: string,
  dest: string,
): Promise<void> {
  await mkdir(dest, { recursive: true });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcChild = join(src, entry.name);
    const destChild = join(dest, entry.name);
    const info = await stat(srcChild);
    if (info.isDirectory()) {
      await _copyDirAsyncRecursive(srcChild, destChild);
    } else {
      await copyFile(srcChild, destChild);
    }
  }
}

function asErrnoException(error: unknown): NodeJS.ErrnoException | null {
  if (error && typeof error === 'object') {
    return error as NodeJS.ErrnoException;
  }
  return null;
}

function toErrorDiagnostic(error: unknown): {
  code?: string;
  name?: string;
  message: string;
} {
  const errno = asErrnoException(error);
  if (!errno) {
    return { message: String(error) };
  }

  return {
    code: typeof errno.code === 'string' ? errno.code : undefined,
    name: errno.name,
    message: errno.message || String(error),
  };
}

// ── Known plugin-ID corrections ─────────────────────────────────────────────
// Some npm packages ship with an openclaw.plugin.json whose "id" field
// doesn't match the ID the plugin code actually exports.  After copying we
// patch both the manifest AND the compiled JS so the Gateway accepts them.
const MANIFEST_ID_FIXES: Record<string, string> = {
  'wecom-openclaw-plugin': 'wecom',
  // @larksuite/openclaw-lark 上游以 "openclaw-lark" 发布，YuanX 以
  // "feishu-openclaw-plugin" 作为规范 id（清单/JS 入口/package.json channel.id 统一）。
  // 运行时校验 plugin id mismatch 时要求三者一致，漏改 package.json 会导致
  // startup migration 的 missing-plugin 修复尝试重装而失败。
  'openclaw-lark': 'feishu-openclaw-plugin',
};

/**
 * After a plugin has been copied to ~/.openclaw/extensions/<dir>, fix any
 * known manifest-ID mismatches so the Gateway can load the plugin.
 * Also keeps package.json npm metadata usable by OpenClaw's repair planner.
 */
export function fixupPluginManifest(targetDir: string): void {
  // 1. Fix openclaw.plugin.json id
  const manifestPath = join(targetDir, 'openclaw.plugin.json');
  try {
    const raw = readFileSync(fsPath(manifestPath), 'utf-8');
    const manifest = JSON.parse(raw);
    const oldId = manifest.id as string | undefined;
    let modified = false;
    if (oldId && MANIFEST_ID_FIXES[oldId]) {
      const newId = MANIFEST_ID_FIXES[oldId];
      manifest.id = newId;
      modified = true;
      logger.info(`[plugin] Fixed manifest ID: ${oldId} → ${newId}`);
    }

    // OpenClaw 2026.7.1 treats configured channel plugins without a static
    // channelConfigs descriptor as stale/missing and invokes its npm repair
    // flow. The WeCom package has no descriptor upstream, so provide a
    // permissive schema that preserves YuanX's existing channel config fields.
    if (manifest.id === 'wecom' && !manifest.channelConfigs?.wecom) {
      manifest.channelConfigs = {
        ...(manifest.channelConfigs ?? {}),
        wecom: {
          schema: {
            type: 'object',
            additionalProperties: true,
          },
        },
      };
      modified = true;
      logger.info('[plugin] Added WeCom channelConfigs compatibility descriptor');
    }

    if (modified) {
      writeFileSync(
        fsPath(manifestPath),
        JSON.stringify(manifest, null, 2) + '\n',
        'utf-8',
      );
    }
  } catch {
    // manifest may not exist yet — ignore
  }

  // 2. Keep package.json package-manager metadata valid
  const pkgPath = join(targetDir, 'package.json');
  try {
    const raw = readFileSync(fsPath(pkgPath), 'utf-8');
    const pkg = JSON.parse(raw);
    let modified = false;

    // Keep the real upstream npm package name/spec even though YuanX patches
    // the effective plugin id. Rewriting these to the non-existent
    // `@wecom/wecom` package makes OpenClaw's repair planner fail before the
    // Gateway starts. Restore metadata previously rewritten by older YuanX
    // compatibility code.
    if (pkg.name === '@wecom/wecom') {
      pkg.name = '@wecom/wecom-openclaw-plugin';
      modified = true;
    }
    const install = pkg.openclaw?.install;
    if (install?.npmSpec === '@wecom/wecom') {
      install.npmSpec = '@wecom/wecom-openclaw-plugin';
      modified = true;
    }

    // Unify the npm package's channel.id with the canonical plugin id.
    // The Gateway reads package.json channel metadata when validating/repairing
    // configured channel plugins; a leftover upstream id (e.g. "openclaw-lark")
    // vs the effective id ("feishu-openclaw-plugin") triggers a plugin id
    // mismatch during startup migration's missing-plugin repair.
    const pkgOpenClaw = pkg.openclaw as Record<string, unknown> | undefined;
    const channel = pkgOpenClaw?.channel as { id?: string } | undefined;
    const fixedChannelId =
      typeof channel?.id === 'string' ? MANIFEST_ID_FIXES[channel.id] : undefined;
    if (pkgOpenClaw && channel && typeof channel.id === 'string' && fixedChannelId) {
      pkgOpenClaw.channel = { ...channel, id: fixedChannelId };
      modified = true;
      logger.info(`[plugin] Unified package.json channel id: ${channel.id} → ${fixedChannelId}`);
    }

    if (modified) {
      writeFileSync(
        fsPath(pkgPath),
        JSON.stringify(pkg, null, 2) + '\n',
        'utf-8',
      );
      logger.info(`[plugin] Restored package.json npm metadata in ${targetDir}`);
    }
  } catch {
    // ignore
  }

  // 3. Fix hardcoded plugin IDs in compiled JS entry files.
  //    The Gateway validates that the JS export's `id` matches the manifest.
  patchPluginEntryIds(targetDir);
}

/**
 * Patch the compiled JS entry files so the hardcoded `id` field in the
 * plugin export matches the manifest.  Without this, the Gateway rejects
 * the plugin with "plugin id mismatch".
 */
function patchPluginEntryIds(targetDir: string): void {
  const pkgPath = join(targetDir, 'package.json');
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
  } catch {
    return;
  }

  const openclaw = pkg.openclaw as Record<string, unknown> | undefined;
  const extensionEntries = (
    (openclaw?.extensions as string[] | undefined) ?? []
  ).filter((e) => typeof e === 'string');
  const entryFiles = [pkg.main, pkg.module, ...extensionEntries].filter(
    Boolean,
  ) as string[];

  for (const entry of entryFiles) {
    const entryPath = join(targetDir, entry);
    if (!existsSync(entryPath)) continue;

    let content: string;
    try {
      content = readFileSync(entryPath, 'utf-8');
    } catch {
      continue;
    }

    let patched = false;
    for (const [wrongId, correctId] of Object.entries(MANIFEST_ID_FIXES)) {
      // Match patterns like:  id: "wecom-openclaw-plugin"  or  id: 'wecom-openclaw-plugin'
      const escapedWrongId = wrongId.replace(/-/g, '\\-');
      const pattern = new RegExp(
        `(\\bid\\s*:\\s*)(["'])${escapedWrongId}\\2`,
        'g',
      );
      const replaced = content.replace(pattern, `$1$2${correctId}$2`);
      if (replaced !== content) {
        content = replaced;
        patched = true;
        logger.info(
          `[plugin] Patched plugin ID in ${entry}: "${wrongId}" → "${correctId}"`,
        );
      }
    }

    if (patched) {
      writeFileSync(fsPath(entryPath), content, 'utf-8');
    }
  }
}

// ── Plugin npm name mapping ──────────────────────────────────────────────────

// info 插件 npm 包名映射（qqbot 使用本地镜像包；feishu 使用外部 @larksuite/openclaw-lark）
const PLUGIN_NPM_NAMES: Record<string, string> = {
  dingtalk: '@soimy/dingtalk',
  wecom: '@wecom/wecom-openclaw-plugin',
  qqbot: '@openclaw/qqbot',
  'feishu-openclaw-plugin': '@larksuite/openclaw-lark',
  'openclaw-weixin': '@tencent-weixin/openclaw-weixin',
  'clawx-openai-image': 'clawx-openai-image-plugin',
};

/**
 * 需要同步安装元数据的受信官方扩展插件。
 * OpenClaw 2026.6+ 从 SQLite 读取这些记录进行信任校验；
 * OpenClaw 2026.7.1 还依据它们决定启动迁移是否应该更新已安装的插件。
 */
type TrustedOfficialExtensionPlugin = {
  npmName: string;
  /** 当 manifest/config id 与镜像目录名不同时的有效 id */
  pluginId?: string;
  /** path 记录可阻止 OpenClaw 替换 YuanX 已打补丁的镜像 */
  recordSource?: 'npm' | 'path';
  legacyPluginIds?: string[];
};

const TRUSTED_OFFICIAL_EXTENSION_PLUGINS: Record<string, TrustedOfficialExtensionPlugin> = {
  dingtalk: { npmName: '@soimy/dingtalk' },
  // WeCom 有意运行在 YuanX 兼容的 `wecom` id 下，
  // 即使上游包 manifest 仍声明为 `wecom-openclaw-plugin`。
  // 保持 path-owned 以免启动迁移将兼容补丁镜像替换为原始 npm 包。
  wecom: {
    npmName: '@wecom/wecom-openclaw-plugin',
    recordSource: 'path',
    legacyPluginIds: ['wecom-openclaw-plugin'],
  },
  // @larksuite/openclaw-lark 2026.7.9 声明 ./dist/index.js 为 `main`，
  // 但运行时入口发布为 ./index.js。OpenClaw 2026.7.1 在 post-core 冒烟检查中
  // 拒绝旧的受管 npm 记录。让 YuanX 的完整镜像成为规范的 path-owned payload。
  // 规范 id 统一为 feishu-openclaw-plugin（与配置/manifest/清单一致），
  // 上游 openclaw-lark 降级为 legacy 别名，保证 SQLite 记录 key 与配置一致。
  'feishu-openclaw-plugin': {
    npmName: '@larksuite/openclaw-lark',
    pluginId: 'feishu-openclaw-plugin',
    recordSource: 'path',
    legacyPluginIds: ['openclaw-lark', 'feishu'],
  },
  whatsapp: { npmName: '@openclaw/whatsapp' },
  discord: { npmName: '@openclaw/discord' },
  qqbot: { npmName: '@openclaw/qqbot' },
  'openclaw-weixin': { npmName: '@tencent-weixin/openclaw-weixin' },
  'clawx-openai-image': {
    npmName: 'clawx-openai-image-plugin',
    recordSource: 'path',
  },
};

// ── Trusted official plugin install records ──────────────────────────────────

/** 信任安装记录结构 */
type TrustedOfficialPluginInstallRecord = Record<string, unknown> & {
  source: 'npm' | 'path';
  spec: string;
  installPath: string;
  version: string;
  installedAt: string;
};

/** 存储不带 Windows \\?\ 前缀的纯净路径，用于 OpenClaw 安装记录匹配 */
function normalizePluginInstallPathForRecord(targetDir: string): string | null {
  try {
    const resolved = realpathSync(targetDir);
    return path.normalize(resolved);
  } catch {
    return path.normalize(targetDir);
  }
}

/** 构建单个受信官方插件的安装记录 */
function buildTrustedOfficialPluginInstallRecord(
  pluginDirName: string,
  targetDir: string,
): { pluginId: string; record: TrustedOfficialPluginInstallRecord } | null {
  const definition = TRUSTED_OFFICIAL_EXTENSION_PLUGINS[pluginDirName];
  if (!definition) return null;

  const version = readPluginVersion(join(targetDir, 'package.json'));
  const installPath = normalizePluginInstallPathForRecord(targetDir);
  if (!version || !installPath) return null;

  const pluginId = definition.pluginId ?? pluginDirName;
  const installedAt = new Date().toISOString();
  if (definition.recordSource === 'path') {
    return {
      pluginId,
      record: {
        source: 'path',
        spec: targetDir,
        sourcePath: targetDir,
        installPath,
        version,
        installedAt,
      },
    };
  }

  return {
    pluginId,
    record: {
      source: 'npm',
      spec: definition.npmName,
      installPath,
      version,
      resolvedName: definition.npmName,
      resolvedVersion: version,
      resolvedSpec: `${definition.npmName}@${version}`,
      installedAt,
    },
  };
}

/** 收集插件目录名对应的全部安装记录 id（含别名） */
function pluginInstallRecordIds(pluginDirName: string): string[] {
  const definition = TRUSTED_OFFICIAL_EXTENSION_PLUGINS[pluginDirName];
  return [...new Set([
    pluginDirName,
    definition?.pluginId,
    ...(definition?.legacyPluginIds ?? []),
  ].filter((value): value is string => Boolean(value)))];
}

/** 从 openclaw.json 移除遗留的 plugins.installs 元数据 */
async function removeLegacyPluginInstallMetadataFromConfig(pluginIds: string[]): Promise<boolean> {
  const removedIds = new Set<string>();
  const changed = await mutateOpenClawConfig((config) => {
    removedIds.clear();
    const plugins = config.plugins;
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) return;
    const pluginsRecord = plugins as Record<string, unknown>;
    const installs = pluginsRecord.installs;
    if (!installs || typeof installs !== 'object' || Array.isArray(installs)) return;

    const installsRecord = installs as Record<string, unknown>;
    for (const pluginId of pluginIds) {
      if (!Object.hasOwn(installsRecord, pluginId)) continue;
      delete installsRecord[pluginId];
      removedIds.add(pluginId);
    }
    if (removedIds.size > 0 && Object.keys(installsRecord).length === 0) {
      delete pluginsRecord.installs;
    }
  });
  if (removedIds.size > 0) {
    logger.info(`[plugin] Removed legacy config install metadata for: ${[...removedIds].join(', ')}`);
  }
  return changed;
}

/** 归一化路径用于可比较（去除 Windows 长路径前缀并统一大小写） */
function canonicalComparablePath(filePath: string): string {
  let resolved: string;
  try {
    resolved = realpathSync(fsPath(filePath));
  } catch {
    resolved = path.resolve(filePath);
  }
  const withoutLongPathPrefix = resolved.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/i, '');
  return process.platform === 'win32' ? withoutLongPathPrefix.toLowerCase() : withoutLongPathPrefix;
}

/** 将符号链接读取到的相对目标解析为绝对路径（相对链接所在目录） */
function resolveSymlinkTarget(linkPath: string, target: string): string {
  return path.isAbsolute(target) ? target : path.resolve(path.dirname(linkPath), target);
}

/**
 * 判断 openclaw peer 链接是否指向目标运行时目录。
 * 对 junction/符号链接使用 readlinkSync 读取目标再解析比较，
 * 避免对带 \\?\ 前缀的链接路径调用 realpathSync 导致解析失败。
 */
function openClawPeerLinkPointsTo(linkPath: string, openclawDir: string): boolean {
  try {
    const linkStat = lstatSync(fsPath(linkPath));
    if (linkStat.isSymbolicLink()) {
      const target = readlinkSync(fsPath(linkPath));
      const resolvedTarget = resolveSymlinkTarget(linkPath, target);
      return canonicalComparablePath(resolvedTarget) === canonicalComparablePath(openclawDir);
    }
    if (linkStat.isDirectory()) {
      try {
        const packageJson = JSON.parse(
          readFileSync(fsPath(join(linkPath, 'package.json')), 'utf-8'),
        ) as { name?: unknown };
        if (packageJson.name === 'openclaw') {
          return canonicalComparablePath(linkPath) === canonicalComparablePath(openclawDir);
        }
      } catch {
        return false;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * 物化的镜像位于捆绑的 OpenClaw 包树之外，因此 Node 正常的包查找无法解析
 * 其声明的 `openclaw` peer。OpenClaw 2026.7.1 在报告 Gateway 就绪前也会审计此链接。
 */
export function repairPluginOpenClawPeerLink(
  targetDir: string,
  openclawDir = getOpenClawResolvedDir(),
): boolean {
  let packageJson: Record<string, unknown>;
  try {
    packageJson = JSON.parse(readFileSync(fsPath(join(targetDir, 'package.json')), 'utf-8')) as Record<string, unknown>;
  } catch {
    return false;
  }

  const peerDependencies = packageJson.peerDependencies;
  if (
    !peerDependencies
    || typeof peerDependencies !== 'object'
    || Array.isArray(peerDependencies)
    || typeof (peerDependencies as Record<string, unknown>).openclaw !== 'string'
  ) {
    return true;
  }

  if (!existsSync(fsPath(join(openclawDir, 'package.json')))) {
    logger.warn(`[plugin] Cannot link OpenClaw peer for ${targetDir}: runtime package missing at ${openclawDir}`);
    return false;
  }

  const nodeModulesDir = join(targetDir, 'node_modules');
  const linkPath = join(nodeModulesDir, 'openclaw');
  try {
    mkdirSync(fsPath(nodeModulesDir), { recursive: true });
    const nodeModulesStat = lstatSync(fsPath(nodeModulesDir));
    if (!nodeModulesStat.isDirectory() || nodeModulesStat.isSymbolicLink()) {
      logger.warn(`[plugin] Cannot link OpenClaw peer because ${nodeModulesDir} is not a real directory`);
      return false;
    }

    if (openClawPeerLinkPointsTo(linkPath, openclawDir)) {
      return true;
    }

    let existing: ReturnType<typeof lstatSync> | null = null;
    try {
      existing = lstatSync(fsPath(linkPath));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    if (existing) {
      if (existing.isSymbolicLink()) {
        unlinkSync(fsPath(linkPath));
      } else if (existing.isDirectory()) {
        let existingPackageName: unknown;
        try {
          existingPackageName = JSON.parse(
            readFileSync(fsPath(join(linkPath, 'package.json')), 'utf-8'),
          ).name;
        } catch {
          existingPackageName = null;
        }
        if (existingPackageName !== 'openclaw') {
          logger.warn(`[plugin] Cannot replace non-OpenClaw peer directory at ${linkPath}`);
          return false;
        }
        safeRmSync(fsPath(linkPath));
      } else {
        logger.warn(`[plugin] Cannot replace non-directory OpenClaw peer at ${linkPath}`);
        return false;
      }
    }

    const junctionTarget = path.resolve(openclawDir);
    symlinkSync(fsPath(junctionTarget), fsPath(linkPath), 'junction');
    if (!openClawPeerLinkPointsTo(linkPath, openclawDir)) {
      logger.warn(`[plugin] OpenClaw peer link audit failed after creating ${linkPath}`);
      return false;
    }
    logger.info(`[plugin] Linked OpenClaw peer: ${linkPath} → ${openclawDir}`);
    return true;
  } catch (error) {
    logger.warn(`[plugin] Failed to link OpenClaw peer for ${targetDir}:`, error);
    return false;
  }
}

/** 将信任安装记录持久化到 SQLite */
function persistTrustedOfficialPluginInstallRecordsToSqlite(
  records: Record<string, Record<string, unknown>>,
): boolean {
  return upsertPluginInstallRecordsIntoSqlite(records);
}

/**
 * 将 YuanX 镜像插件的安装记录持久化到 OpenClaw 的规范 SQLite 索引。
 * OpenClaw 2026.7.1 将配置级 plugins.installs 视为遗留迁移输入，
 * 因此移除该临时副本而不是重新创建它。可安全重复调用；元数据已是最新时为 no-op。
 */
export async function syncTrustedOfficialPluginInstallRecord(
  pluginDirName: string,
  targetDir: string,
): Promise<boolean> {
  const expected = buildTrustedOfficialPluginInstallRecord(
    pluginDirName,
    targetDir,
  );
  if (!expected) return false;

  if (!existsSync(fsPath(join(targetDir, 'openclaw.plugin.json')))) {
    return false;
  }

  // 即使安装元数据已匹配也要修复此项。复制的插件的 node_modules 有意排除了
  // host peer，而 OpenClaw 的迁移冒烟检查在 Gateway 提供任何运行时回退之前运行。
  repairPluginOpenClawPeerLink(targetDir);

  const recordIds = pluginInstallRecordIds(pluginDirName);
  let jsonChanged = false;
  try {
    ensureOpenClawStateDirExists();
    jsonChanged = await removeLegacyPluginInstallMetadataFromConfig(recordIds);
  } catch (error) {
    // 即使本次无法完成遗留配置清理，也保持规范的 SQLite 修复可用。
    logger.warn(`[plugin] Failed to remove legacy install metadata for ${pluginDirName}:`, error);
  }

  // 移除旧 YuanX/OpenClaw 所有权约定留下的别名，但不要先删除规范 id：
  // upsert 可以原子地替换 npm/path 所有权，而不会产生记录缺失的窗口。
  const staleRecordIds = recordIds.filter((pluginId) => pluginId !== expected.pluginId);
  const removedLegacyRecord = removePluginInstallRecordsFromSqlite(staleRecordIds);
  const sqliteChanged = persistTrustedOfficialPluginInstallRecordsToSqlite({
    [expected.pluginId]: expected.record,
  });
  return jsonChanged || removedLegacyRecord || sqliteChanged;
}

/**
 * 移除不再配置的 YuanX 镜像的元数据。即使其扩展目录已缺失也必须运行：
 * 过期记录本身就足以导致 OpenClaw 的 post-core payload 冒烟检查失败。
 */
export async function removeTrustedOfficialPluginInstallRecord(pluginDirName: string): Promise<boolean> {
  const recordIds = pluginInstallRecordIds(pluginDirName);
  if (recordIds.length === 0) return false;

  let jsonChanged = false;
  try {
    jsonChanged = await removeLegacyPluginInstallMetadataFromConfig(recordIds);
  } catch (error) {
    logger.warn(`[plugin] Failed to remove stale config install metadata for ${pluginDirName}:`, error);
  }
  const sqliteChanged = removePluginInstallRecordsFromSqlite(recordIds);
  return jsonChanged || sqliteChanged;
}

/** 修复磁盘上所有镜像官方插件的安装元数据和 host peer 链接 */
export async function repairTrustedOfficialPluginInstallRecords(): Promise<void> {
  for (const pluginDirName of Object.keys(TRUSTED_OFFICIAL_EXTENSION_PLUGINS)) {
    const targetDir = join(homedir(), '.openclaw', 'extensions', pluginDirName);
    if (!existsSync(fsPath(join(targetDir, 'openclaw.plugin.json')))) {
      continue;
    }
    await syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
  }
}

/** 在打包和开发环境中查找 node_modules 中的插件包路径 */
export function resolvePluginNpmPackagePath(npmName: string): string | null {
  const candidateRoots = app.isPackaged
    ? [app.getAppPath(), process.resourcesPath]
    : [app.getAppPath(), process.cwd(), join(app.getAppPath(), '..')];

  for (const root of candidateRoots) {
    const npmPkgPath = join(root, 'node_modules', ...npmName.split('/'));
    if (existsSync(fsPath(join(npmPkgPath, 'openclaw.plugin.json')))) {
      return npmPkgPath;
    }
  }

  return null;
}

// ── Version helper ───────────────────────────────────────────────────────────

function readPluginVersion(pkgJsonPath: string): string | null {
  try {
    const raw = readFileSync(pkgJsonPath, 'utf-8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version ?? null;
  } catch {
    return null;
  }
}

// ── pnpm-aware node_modules copy helpers ─────────────────────────────────────

/** Walk up from a path until we find a parent named node_modules. */
function findParentNodeModules(startPath: string): string | null {
  let dir = startPath;
  while (dir !== path.dirname(dir)) {
    if (path.basename(dir) === 'node_modules') return dir;
    dir = path.dirname(dir);
  }
  return null;
}

/** List packages inside a node_modules dir (handles @scoped packages). */
function listPackagesInDir(
  nodeModulesDir: string,
): Array<{ name: string; fullPath: string }> {
  const result: Array<{ name: string; fullPath: string }> = [];
  if (!existsSync(nodeModulesDir)) return result;
  const SKIP = new Set([
    '.bin',
    '.package-lock.json',
    '.modules.yaml',
    '.pnpm',
  ]);
  for (const entry of readdirSync(nodeModulesDir, {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    if (SKIP.has(entry.name)) continue;
    const entryPath = join(nodeModulesDir, entry.name);
    if (entry.name.startsWith('@')) {
      try {
        for (const sub of readdirSync(entryPath)) {
          result.push({
            name: `${entry.name}/${sub}`,
            fullPath: join(entryPath, sub),
          });
        }
      } catch {
        /* ignore */
      }
    } else {
      result.push({ name: entry.name, fullPath: entryPath });
    }
  }
  return result;
}

/**
 * Copy a plugin from a pnpm node_modules location, including its
 * transitive runtime dependencies (replicates bundle-openclaw-plugins.mjs
 * logic).
 */
export function copyPluginFromNodeModules(
  npmPkgPath: string,
  targetDir: string,
  npmName: string,
): void {
  let realPath: string;
  try {
    realPath = realpathSync(npmPkgPath);
  } catch {
    try {
      realPath = realpathSync(fsPath(npmPkgPath));
    } catch {
      if (existsSync(npmPkgPath)) {
        realPath = npmPkgPath;
      } else {
        throw new Error(`Cannot resolve real path for ${npmPkgPath}`);
      }
    }
  }

  // 1. Copy plugin package itself
  safeRmSync(fsPath(targetDir));
  mkdirSync(fsPath(targetDir), { recursive: true });
  cpSyncSafe(realPath, targetDir);

  // 2. Collect transitive deps from pnpm virtual store
  const rootVirtualNM = findParentNodeModules(realPath);
  if (!rootVirtualNM) {
    logger.warn(
      `[plugin] Cannot find virtual store node_modules for ${npmName}, plugin may lack deps`,
    );
    return;
  }

  // Read peer deps to skip (they're provided by the host gateway)
  const SKIP_PACKAGES = new Set(['typescript', '@playwright/test']);
  try {
    const pluginPkg = JSON.parse(
      readFileSync(join(targetDir, 'package.json'), 'utf-8'),
    );
    for (const peer of Object.keys(pluginPkg.peerDependencies || {})) {
      SKIP_PACKAGES.add(peer);
    }
  } catch {
    /* ignore */
  }

  const collected = new Map<string, string>(); // realPath → packageName
  const queue: Array<{ nodeModulesDir: string; skipPkg: string }> = [
    { nodeModulesDir: rootVirtualNM, skipPkg: npmName },
  ];

  while (queue.length > 0) {
    const { nodeModulesDir, skipPkg } = queue.shift()!;
    for (const { name, fullPath } of listPackagesInDir(nodeModulesDir)) {
      if (name === skipPkg) continue;
      if (SKIP_PACKAGES.has(name) || name.startsWith('@types/')) continue;
      let depRealPath: string;
      try {
        depRealPath = realpathSync(fullPath);
      } catch {
        try {
          depRealPath = realpathSync(fsPath(fullPath));
        } catch {
          if (existsSync(fullPath)) {
            depRealPath = fullPath;
          } else {
            continue;
          }
        }
      }
      if (collected.has(depRealPath)) continue;
      collected.set(depRealPath, name);
      const depVirtualNM = findParentNodeModules(depRealPath);
      if (depVirtualNM && depVirtualNM !== nodeModulesDir) {
        queue.push({ nodeModulesDir: depVirtualNM, skipPkg: name });
      }
    }
  }

  // 3. Copy flattened deps into targetDir/node_modules/
  const outputNM = join(targetDir, 'node_modules');
  mkdirSync(fsPath(outputNM), { recursive: true });
  const copiedNames = new Set<string>();
  for (const [depRealPath, pkgName] of collected) {
    if (copiedNames.has(pkgName)) continue;
    copiedNames.add(pkgName);
    const dest = join(outputNM, pkgName);
    try {
      mkdirSync(fsPath(path.dirname(dest)), { recursive: true });
      cpSyncSafe(depRealPath, dest);
    } catch {
      /* skip individual dep failures */
    }
  }

  // 4. Check for missing deps in project root node_modules and copy them
  //    This handles cases where pnpm virtual store resolution fails
  try {
    const projectRoot = app.isPackaged
      ? path.dirname(process.resourcesPath)
      : app.getAppPath();
    const projectNM = join(projectRoot, 'node_modules');
    if (existsSync(projectNM)) {
      const pluginPkgPath = join(targetDir, 'package.json');
      const pluginPkg = JSON.parse(readFileSync(pluginPkgPath, 'utf-8'));
      const deps = Object.keys(pluginPkg.dependencies || {});
      for (const depName of deps) {
        const depInOutput = join(outputNM, depName);
        if (!existsSync(depInOutput)) {
          const depInProject = join(projectNM, depName);
          if (existsSync(depInProject)) {
            let srcPath = depInProject;
            try {
              srcPath = realpathSync(fsPath(depInProject));
            } catch {
              /* use original path */
            }
            try {
              mkdirSync(fsPath(path.dirname(depInOutput)), { recursive: true });
              cpSyncSafe(srcPath, depInOutput);
              copiedNames.add(depName);
              logger.info(
                `[plugin] Copied missing dep ${depName} from project node_modules for ${npmName}`,
              );
            } catch (err) {
              logger.warn(
                `[plugin] Failed to copy missing dep ${depName} for ${npmName}:`,
                err,
              );
            }
          }
        }
      }
    }
  } catch (err) {
    logger.warn(
      `[plugin] Failed to check project node_modules for missing deps:`,
      err,
    );
  }

  logger.info(`[plugin] Copied ${copiedNames.size} deps for ${npmName}`);
}

// ── Core install / upgrade logic ─────────────────────────────────────────────

// OpenClaw 3.22+ 捆绑的内置插件，这些插件不需要复制到全局目录
// feishu 使用外部 @larksuite/openclaw-lark，不在此列表中
const BUILTIN_OPENCLAW_PLUGINS = new Set(['qqbot', 'discord', 'telegram']);

/** info 插件安装结果：installed 是否成功、warning 提示、peerLinkOk 表示 openclaw peer 链接审计结果 */
export type PluginInstallResult = {
  installed: boolean;
  warning?: string;
  peerLinkOk?: boolean;
};

export async function ensurePluginInstalled(
  pluginDirName: string,
  candidateSources: string[],
  pluginLabel: string,
): Promise<PluginInstallResult> {
  // 检查是否是 OpenClaw 捆绑的内置插件
  if (BUILTIN_OPENCLAW_PLUGINS.has(pluginDirName)) {
    // 检查 OpenClaw 捆绑目录中是否存在该插件
    const openclawDir = getOpenClawDir();
    const bundledPluginPath = join(
      openclawDir,
      'dist',
      'extensions',
      pluginDirName,
      'openclaw.plugin.json',
    );
    if (existsSync(bundledPluginPath)) {
      logger.info(
        `[plugin] ${pluginLabel} is bundled with OpenClaw, skipping global install`,
      );
      return { installed: true };
    }
  }

  const targetDir = join(homedir(), '.openclaw', 'extensions', pluginDirName);
  const targetManifest = join(targetDir, 'openclaw.plugin.json');
  const targetPkgJson = join(targetDir, 'package.json');

  const sourceDir = candidateSources.find((dir) =>
    existsSync(join(dir, 'openclaw.plugin.json')),
  );

  // info 安装/校验成功后的统一收尾：记录信任安装记录并修复 openclaw peer 链接
  async function finalizeInstalledMirror(): Promise<{ installed: true; peerLinkOk: boolean }> {
    await syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
    return { installed: true, peerLinkOk: repairPluginOpenClawPeerLink(targetDir) };
  }

  // If already installed, check whether an upgrade is available
  if (existsSync(targetManifest)) {
    if (!sourceDir) {
      return await finalizeInstalledMirror(); // no bundled source to compare, keep existing
    }
    const installedVersion = readPluginVersion(targetPkgJson);
    const sourceVersion = readPluginVersion(join(sourceDir, 'package.json'));
    if (
      !sourceVersion ||
      !installedVersion ||
      sourceVersion === installedVersion
    ) {
      return await finalizeInstalledMirror(); // same version or unable to compare
    }
    // Version differs — fall through to overwrite install
    logger.info(
      `[plugin] Upgrading ${pluginLabel} plugin: ${installedVersion} → ${sourceVersion}`,
    );
  }

  // Fresh install or upgrade — try bundled/build sources first
  if (sourceDir) {
    const extensionsRoot = join(homedir(), '.openclaw', 'extensions');
    const attempts: Array<{
      attempt: number;
      code?: string;
      name?: string;
      message: string;
    }> = [];
    const maxAttempts = process.platform === 'win32' ? 2 : 1;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        mkdirSync(fsPath(extensionsRoot), { recursive: true });
        safeRmSync(fsPath(targetDir));
        cpSyncSafe(sourceDir, targetDir);
        if (!existsSync(join(targetDir, 'openclaw.plugin.json'))) {
          return {
            installed: false,
            warning: `Failed to install ${pluginLabel} plugin mirror (manifest missing).`,
          };
        }
        fixupPluginManifest(targetDir);
        const installed = await finalizeInstalledMirror();
        logger.info(
          `Installed ${pluginLabel} plugin from bundled mirror: ${sourceDir}`,
        );
        return installed;
      } catch (error) {
        const diagnostic = toErrorDiagnostic(error);
        attempts.push({ attempt, ...diagnostic });
        if (attempt < maxAttempts) {
          try {
            safeRmSync(fsPath(targetDir));
          } catch {
            // Ignore cleanup failures before retry.
          }
        }
      }
    }

    logger.warn(`[plugin] Bundled mirror install failed for ${pluginLabel}`, {
      pluginDirName,
      pluginLabel,
      sourceDir,
      targetDir,
      platform: process.platform,
      attempts,
    });

    return {
      installed: false,
      warning: `Failed to install bundled ${pluginLabel} plugin mirror`,
    };
  }

  // Dev mode fallback: copy from node_modules with pnpm-aware dep resolution
  if (!app.isPackaged) {
    const npmName = PLUGIN_NPM_NAMES[pluginDirName];
    if (npmName) {
      const npmPkgPath = resolvePluginNpmPackagePath(npmName);
      if (npmPkgPath && existsSync(join(npmPkgPath, 'openclaw.plugin.json'))) {
        const installedVersion = existsSync(targetPkgJson)
          ? readPluginVersion(targetPkgJson)
          : null;
        const sourceVersion = readPluginVersion(
          join(npmPkgPath, 'package.json'),
        );
        if (
          sourceVersion &&
          (!installedVersion || sourceVersion !== installedVersion)
        ) {
          logger.info(
            `[plugin] ${installedVersion ? 'Upgrading' : 'Installing'} ${pluginLabel} plugin` +
              `${installedVersion ? `: ${installedVersion} → ${sourceVersion}` : `: ${sourceVersion}`} (dev/node_modules)`,
          );
          try {
            mkdirSync(fsPath(join(homedir(), '.openclaw', 'extensions')), {
              recursive: true,
            });
            copyPluginFromNodeModules(npmPkgPath, targetDir, npmName);
            fixupPluginManifest(targetDir);
            if (existsSync(join(targetDir, 'openclaw.plugin.json'))) {
              return await finalizeInstalledMirror();
            }
          } catch (err) {
            logger.warn(
              `[plugin] Failed to install ${pluginLabel} plugin from node_modules`,
              {
                pluginDirName,
                pluginLabel,
                npmName,
                npmPkgPath,
                targetDir,
                platform: process.platform,
                ...toErrorDiagnostic(err),
              },
            );
          }
        } else if (existsSync(targetManifest)) {
          return await finalizeInstalledMirror(); // same version, already installed
        }
      }
    }
  }

  return {
    installed: false,
    warning: `Bundled ${pluginLabel} plugin mirror not found. Checked: ${candidateSources.join(' | ')}`,
  };
}

// ── Candidate source path builder ────────────────────────────────────────────

export function buildCandidateSources(pluginDirName: string): string[] {
  if (app.isPackaged) {
    return [
      join(process.resourcesPath, 'openclaw-plugins', pluginDirName),
      join(
        process.resourcesPath,
        'app.asar.unpacked',
        'build',
        'openclaw-plugins',
        pluginDirName,
      ),
      join(
        process.resourcesPath,
        'app.asar.unpacked',
        'openclaw-plugins',
        pluginDirName,
      ),
    ];
  }

  const sources = [
    join(app.getAppPath(), 'build', 'openclaw-plugins', pluginDirName),
    join(app.getAppPath(), 'resources', 'openclaw-plugins', pluginDirName),
    join(__dirname, '../../../build/openclaw-plugins', pluginDirName),
  ];

  if (pluginDirName === 'qqbot') {
    sources.push(
      join(app.getAppPath(), 'node_modules', '@openclaw', 'qqbot'),
      join(
        app.getAppPath(),
        'node_modules',
        '@tencent-connect',
        'openclaw-qqbot',
      ),
    );
  }

  return sources;
}

// ── Per-channel plugin helpers ───────────────────────────────────────────────

export function ensureDingTalkPluginInstalled(): Promise<PluginInstallResult> {
  return ensurePluginInstalled(
    'dingtalk',
    buildCandidateSources('dingtalk'),
    'DingTalk',
  );
}

export function ensureWeComPluginInstalled(): Promise<PluginInstallResult> {
  return ensurePluginInstalled(
    'wecom',
    buildCandidateSources('wecom'),
    'WeCom',
  );
}

export function ensureFeishuPluginInstalled(): Promise<{
  installed: boolean;
  warning?: string;
}> {
  // info feishu 使用外部 @larksuite/openclaw-lark 插件，而非内置 feishu
  return ensurePluginInstalled(
    'feishu-openclaw-plugin',
    buildCandidateSources('feishu-openclaw-plugin'),
    'Feishu',
  );
}

export function ensureQQBotPluginInstalled(): Promise<PluginInstallResult> {
  return ensurePluginInstalled(
    'qqbot',
    buildCandidateSources('qqbot'),
    'QQ Bot',
  );
}

export function ensureWeChatPluginInstalled(): Promise<{
  installed: boolean;
  warning?: string;
}> {
  return ensurePluginInstalled(
    'openclaw-weixin',
    buildCandidateSources('openclaw-weixin'),
    'WeChat',
  );
}

export function ensureClawXOpenAiImagePluginInstalled(): Promise<PluginInstallResult> {
  return ensurePluginInstalled(
    'clawx-openai-image',
    buildCandidateSources('clawx-openai-image'),
    'ClawX OpenAI Image',
  );
}

// ── Bulk startup installer ───────────────────────────────────────────────────

/**
 * All bundled plugins, in the same order as after-pack.cjs BUNDLED_PLUGINS.
 */
const ALL_BUNDLED_PLUGINS = [
  { fn: ensureDingTalkPluginInstalled, label: 'DingTalk' },
  { fn: ensureWeComPluginInstalled, label: 'WeCom' },
  { fn: ensureQQBotPluginInstalled, label: 'QQBot' },
  { fn: ensureFeishuPluginInstalled, label: 'Feishu' },
  { fn: ensureWeChatPluginInstalled, label: 'WeChat' },
] as const;

/**
 * Ensure all bundled OpenClaw plugins are installed/upgraded in
 * `~/.openclaw/extensions/`.  Designed to be called once at app startup
 * as a fire-and-forget task — errors are logged but never thrown.
 */
export async function ensureAllBundledPluginsInstalled(): Promise<void> {
  for (const { fn, label } of ALL_BUNDLED_PLUGINS) {
    try {
      const result = await fn();
      if (result.warning) {
        logger.warn(`[plugin] ${label}: ${result.warning}`);
      }
    } catch (error) {
      logger.warn(`[plugin] Failed to install/upgrade ${label} plugin:`, error);
    }
  }
  await repairTrustedOfficialPluginInstallRecords();
}
