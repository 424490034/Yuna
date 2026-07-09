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
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  realpathSync,
} from 'node:fs';
import { readdir, stat, copyFile, mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { logger } from './logger';
import { getOpenClawDir } from './paths';
import {
  upsertPluginInstallRecordsIntoSqlite,
  ensureOpenClawStateDirExists,
} from './plugin-install-index';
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
  'openclaw-qqbot': 'qqbot',
};

/**
 * After a plugin has been copied to ~/.openclaw/extensions/<dir>, fix any
 * known manifest-ID mismatches so the Gateway can load the plugin.
 * Also patches package.json fields that the Gateway uses as "entry hints".
 */
export function fixupPluginManifest(targetDir: string): void {
  // 1. Fix openclaw.plugin.json id
  const manifestPath = join(targetDir, 'openclaw.plugin.json');
  try {
    const raw = readFileSync(manifestPath, 'utf-8');
    const manifest = JSON.parse(raw);
    const oldId = manifest.id as string | undefined;
    if (oldId && MANIFEST_ID_FIXES[oldId]) {
      const newId = MANIFEST_ID_FIXES[oldId];
      manifest.id = newId;
      writeFileSync(
        fsPath(manifestPath),
        JSON.stringify(manifest, null, 2) + '\n',
        'utf-8',
      );
      logger.info(`[plugin] Fixed manifest ID: ${oldId} → ${newId}`);
    }
  } catch {
    // manifest may not exist yet — ignore
  }

  // 2. Fix package.json fields that Gateway uses as "entry hints"
  const pkgPath = join(targetDir, 'package.json');
  try {
    const raw = readFileSync(pkgPath, 'utf-8');
    const pkg = JSON.parse(raw);
    let modified = false;

    // Check if the package name contains a legacy ID that needs fixing
    for (const [oldId, newId] of Object.entries(MANIFEST_ID_FIXES)) {
      if (typeof pkg.name === 'string' && pkg.name.includes(oldId)) {
        pkg.name = pkg.name.replace(oldId, newId);
        modified = true;
      }
      const install = pkg.openclaw?.install;
      if (install) {
        if (
          typeof install.npmSpec === 'string' &&
          install.npmSpec.includes(oldId)
        ) {
          install.npmSpec = install.npmSpec.replace(oldId, newId);
          modified = true;
        }
        if (
          typeof install.localPath === 'string' &&
          install.localPath.includes(oldId)
        ) {
          install.localPath = install.localPath.replace(oldId, newId);
          modified = true;
        }
      }
    }

    if (modified) {
      writeFileSync(
        fsPath(pkgPath),
        JSON.stringify(pkg, null, 2) + '\n',
        'utf-8',
      );
      logger.info(`[plugin] Fixed package.json entry hints in ${targetDir}`);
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

/** YuanX 受信官方扩展插件映射（目录名 → npm 包名） */
const TRUSTED_OFFICIAL_EXTENSION_PLUGINS: Record<string, string> = {
  dingtalk: '@soimy/dingtalk',
  wecom: '@wecom/wecom-openclaw-plugin',
  whatsapp: '@openclaw/whatsapp',
  'feishu-openclaw-plugin': '@larksuite/openclaw-lark',
  'openclaw-weixin': '@tencent-weixin/openclaw-weixin',
};

/** OpenClaw 配置文件路径 */
const OPENCLAW_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json');

// ── Trusted official plugin install records ──────────────────────────────────

/** 信任安装记录结构 */
type TrustedOfficialPluginInstallRecord = {
  source: string;
  spec: string;
  installPath: string;
  version: string;
  resolvedName: string;
  resolvedVersion: string;
  resolvedSpec: string;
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
): TrustedOfficialPluginInstallRecord | null {
  const npmName = TRUSTED_OFFICIAL_EXTENSION_PLUGINS[pluginDirName];
  if (!npmName) return null;

  const version = readPluginVersion(join(targetDir, 'package.json'));
  const installPath = normalizePluginInstallPathForRecord(targetDir);
  if (!version || !installPath) return null;

  return {
    source: 'npm',
    spec: `${npmName}@${version}`,
    installPath,
    version,
    resolvedName: npmName,
    resolvedVersion: version,
    resolvedSpec: `${npmName}@${version}`,
    installedAt: new Date().toISOString(),
  };
}

/** 将信任安装记录持久化到 SQLite */
function persistTrustedOfficialPluginInstallRecordsToSqlite(
  records: Record<string, Record<string, unknown>>,
): boolean {
  return upsertPluginInstallRecordsIntoSqlite(records);
}

/** 比较已有记录与期望记录是否一致 */
function trustedInstallRecordMatches(
  existing: unknown,
  expected: TrustedOfficialPluginInstallRecord,
): boolean {
  if (!existing || typeof existing !== 'object') return false;
  const record = existing as Record<string, unknown>;
  return (
    record.source === expected.source &&
    record.spec === expected.spec &&
    record.installPath === expected.installPath &&
    record.version === expected.version
  );
}

/**
 * 同时持久化到 openclaw.sqlite 以供 OpenClaw 2026.6+ 信任校验。
 * 可安全重复调用；元数据已是最新时为 no-op。
 */
export function syncTrustedOfficialPluginInstallRecord(
  pluginDirName: string,
  targetDir: string,
): boolean {
  const expected = buildTrustedOfficialPluginInstallRecord(
    pluginDirName,
    targetDir,
  );
  if (!expected) return false;

  if (!existsSync(fsPath(join(targetDir, 'openclaw.plugin.json')))) {
    return false;
  }

  let jsonChanged = false;

  try {
    ensureOpenClawStateDirExists();
    if (!existsSync(fsPath(OPENCLAW_CONFIG_PATH))) {
      return false;
    }

    const raw = readFileSync(fsPath(OPENCLAW_CONFIG_PATH), 'utf-8');
    const config = JSON.parse(raw) as Record<string, unknown>;
    let plugins = config.plugins;
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) {
      plugins = { enabled: true, installs: {} };
      config.plugins = plugins;
    }

    const pluginsRecord = plugins as Record<string, unknown>;
    const installs = pluginsRecord.installs;
    const installsRecord =
      installs && typeof installs === 'object' && !Array.isArray(installs)
        ? (installs as Record<string, unknown>)
        : {};

    const existing = installsRecord[pluginDirName];
    if (!trustedInstallRecordMatches(existing, expected)) {
      installsRecord[pluginDirName] = expected;
      pluginsRecord.installs = installsRecord;
      writeFileSync(
        fsPath(OPENCLAW_CONFIG_PATH),
        `${JSON.stringify(config, null, 2)}\n`,
        'utf-8',
      );
      logger.info(
        `[plugin] Synced trusted install metadata for ${pluginDirName}`,
      );
      jsonChanged = true;
    }
  } catch (error) {
    logger.warn(
      `[plugin] Failed to sync trusted install metadata for ${pluginDirName}:`,
      error,
    );
    return false;
  }

  const sqliteChanged = persistTrustedOfficialPluginInstallRecordsToSqlite({
    [pluginDirName]: expected as unknown as Record<string, unknown>,
  });

  return jsonChanged || sqliteChanged;
}

/** 修复磁盘上所有镜像官方插件的信任安装元数据 */
export function repairTrustedOfficialPluginInstallRecords(): void {
  for (const pluginDirName of Object.keys(TRUSTED_OFFICIAL_EXTENSION_PLUGINS)) {
    const targetDir = join(homedir(), '.openclaw', 'extensions', pluginDirName);
    if (!existsSync(fsPath(join(targetDir, 'openclaw.plugin.json')))) {
      continue;
    }
    syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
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
  rmSync(fsPath(targetDir), { recursive: true, force: true });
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

export function ensurePluginInstalled(
  pluginDirName: string,
  candidateSources: string[],
  pluginLabel: string,
): { installed: boolean; warning?: string } {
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

  // If already installed, check whether an upgrade is available
  if (existsSync(targetManifest)) {
    if (!sourceDir) {
      syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
      return { installed: true }; // no bundled source to compare, keep existing
    }
    const installedVersion = readPluginVersion(targetPkgJson);
    const sourceVersion = readPluginVersion(join(sourceDir, 'package.json'));
    if (
      !sourceVersion ||
      !installedVersion ||
      sourceVersion === installedVersion
    ) {
      syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
      return { installed: true }; // same version or unable to compare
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
        rmSync(fsPath(targetDir), { recursive: true, force: true });
        cpSyncSafe(sourceDir, targetDir);
        if (!existsSync(join(targetDir, 'openclaw.plugin.json'))) {
          return {
            installed: false,
            warning: `Failed to install ${pluginLabel} plugin mirror (manifest missing).`,
          };
        }
        fixupPluginManifest(targetDir);
        syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
        logger.info(
          `Installed ${pluginLabel} plugin from bundled mirror: ${sourceDir}`,
        );
        return { installed: true };
      } catch (error) {
        const diagnostic = toErrorDiagnostic(error);
        attempts.push({ attempt, ...diagnostic });
        if (attempt < maxAttempts) {
          try {
            rmSync(fsPath(targetDir), { recursive: true, force: true });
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
              syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
              return { installed: true };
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
          syncTrustedOfficialPluginInstallRecord(pluginDirName, targetDir);
          return { installed: true }; // same version, already installed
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

export function ensureDingTalkPluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
  return ensurePluginInstalled(
    'dingtalk',
    buildCandidateSources('dingtalk'),
    'DingTalk',
  );
}

export function ensureWeComPluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
  return ensurePluginInstalled(
    'wecom',
    buildCandidateSources('wecom'),
    'WeCom',
  );
}

export function ensureFeishuPluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
  // info feishu 使用外部 @larksuite/openclaw-lark 插件，而非内置 feishu
  return ensurePluginInstalled(
    'feishu-openclaw-plugin',
    buildCandidateSources('feishu-openclaw-plugin'),
    'Feishu',
  );
}

export function ensureQQBotPluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
  return ensurePluginInstalled(
    'qqbot',
    buildCandidateSources('qqbot'),
    'QQ Bot',
  );
}

export function ensureWeChatPluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
  return ensurePluginInstalled(
    'openclaw-weixin',
    buildCandidateSources('openclaw-weixin'),
    'WeChat',
  );
}

export function ensureClawXOpenAiImagePluginInstalled(): {
  installed: boolean;
  warning?: string;
} {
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
      const result = fn();
      if (result.warning) {
        logger.warn(`[plugin] ${label}: ${result.warning}`);
      }
    } catch (error) {
      logger.warn(`[plugin] Failed to install/upgrade ${label} plugin:`, error);
    }
  }
  repairTrustedOfficialPluginInstallRecords();
}
