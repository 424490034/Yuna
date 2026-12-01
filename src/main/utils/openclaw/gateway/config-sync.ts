import { app } from 'electron';
import path, { dirname } from 'path';
import {
  existsSync,
  readFileSync,
  mkdirSync,
  readdirSync,
  symlinkSync,
  cpSync,
} from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { OpenClawControlModel } from '../../nodeServer/store/ai/openclawControl';
import type { OpenClawControl } from '../../nodeServer/types/ai/openclawControlType';
import {
  getApiKey,
  getDefaultProvider,
  getProvider,
} from '../utils/secure-storage';
import {
  getProviderEnvVar,
  getKeyableProviderTypes,
} from '../utils/provider-registry';
import {
  getOpenClawDir,
  getOpenClawEntryPath,
  getOpenClawResolvedDir,
  isOpenClawPresent,
} from '../utils/paths';
import { getUvMirrorEnv } from '../utils/uv-env';
import { runOpenClawPrelaunchMaintenance } from './skills-symlink-cleanup';
import {
  cleanupDanglingWeChatPluginState,
  listConfiguredChannelsFromConfig,
  readOpenClawConfig,
} from '../utils/channel-config';
import {
  sanitizeOpenClawConfig,
  batchSyncConfigFields,
} from '../utils/openclaw-auth';
import { buildProxyEnv, resolveProxySettings } from '../utils/proxy';
import { syncProxyConfigToOpenClaw } from '../utils/openclaw-proxy';
import { logger } from '../utils/logger';
import { prependPathEntry } from '../utils/env-path';
import {
  syncAllProviderAuthToRuntime,
  syncAgentModelsToRuntime,
} from '../services/providers/provider-runtime-sync';
import {
  copyPluginFromNodeModules,
  cpSyncSafe,
  fixupPluginManifest,
  repairTrustedOfficialPluginInstallRecords,
  removeTrustedOfficialPluginInstallRecord,
  resolvePluginNpmPackagePath,
} from '../utils/plugin-install';
import { safeRmSync } from '../utils/safe-fs';
import {
  ensureOpenClaw2026_7_1UpgradeSnapshot,
  quarantineLegacyUpdateCheckState,
} from '../utils/openclaw-upgrade-snapshot';
import { stripSystemdSupervisorEnv } from './config-sync-env';
import { getMiseNodeBinDir, getMiseShimsDir, getRuntimeBinDir, getBinaryExecutionEnv } from '../../binary/binaryEnv';

function fsPath(filePath: string): string {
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

export interface GatewayLaunchContext {
  appSettings: OpenClawControl;
  openclawDir: string;
  entryScript: string;
  gatewayArgs: string[];
  forkEnv: Record<string, string | undefined>;
  mode: 'dev' | 'packaged';
  binPathExists: boolean;
  loadedProviderKeyCount: number;
  proxySummary: string;
  channelStartupSummary: string;
}

// ── Auto-upgrade bundled plugins on startup ──────────────────────

// info 频道插件映射（qqbot 已内聚在 openclaw 中，无需外部安装；feishu 内置插件存在加载问题，使用外部 @larksuite/openclaw-lark）
const CHANNEL_PLUGIN_MAP: Record<string, { dirName: string; npmName: string }> =
  {
    dingtalk: { dirName: 'dingtalk', npmName: '@soimy/dingtalk' },
    wecom: { dirName: 'wecom', npmName: '@wecom/wecom-openclaw-plugin' },
    feishu: {
      dirName: 'feishu-openclaw-plugin',
      npmName: '@larksuite/openclaw-lark',
    },
    discord: { dirName: 'discord', npmName: '@openclaw/discord' },
    qqbot: { dirName: 'qqbot', npmName: '@openclaw/qqbot' },
    whatsapp: { dirName: 'whatsapp', npmName: '@openclaw/whatsapp' },
    'openclaw-weixin': {
      dirName: 'openclaw-weixin',
      npmName: '@tencent-weixin/openclaw-weixin',
    },
  };

/**
 * 动态扫描 OpenClaw 运行时 dist/extensions/ 目录，
 * 返回所有内置扩展插件的 ID 列表。
 * 仅清理实际被内置打包的插件（如 telegram 在 2026.6.10 中），
 * 避免误删非内置的镜像副本。
 */
function listBundledOpenClawExtensionPluginIds(): string[] {
  const extensionsDir = join(getOpenClawResolvedDir(), 'dist', 'extensions');
  if (!existsSync(fsPath(extensionsDir))) {
    return [];
  }

  const pluginIds: string[] = [];
  for (const entry of readdirSync(fsPath(extensionsDir), {
    withFileTypes: true,
  })) {
    if (!entry.isDirectory()) continue;

    const manifestPath = join(
      extensionsDir,
      entry.name,
      'openclaw.plugin.json',
    );
    if (!existsSync(fsPath(manifestPath))) continue;

    try {
      const parsed = JSON.parse(
        readFileSync(fsPath(manifestPath), 'utf-8'),
      ) as { id?: unknown };
      if (typeof parsed.id === 'string' && parsed.id.trim()) {
        pluginIds.push(parsed.id.trim());
      }
    } catch {
      // 忽略格式错误的 manifest
    }
  }

  return pluginIds;
}

function cleanupStaleBuiltInExtensions(): void {
  for (const ext of listBundledOpenClawExtensionPluginIds()) {
    const extDir = join(homedir(), '.openclaw', 'extensions', ext);
    // info 使用 fsPath 包裹路径以兼容 Windows 长路径
    if (existsSync(fsPath(extDir))) {
      logger.info(`[plugin] Removing stale built-in extension copy: ${ext}`);
      try {
        safeRmSync(fsPath(extDir));
      } catch (err) {
        logger.warn(`[plugin] Failed to remove stale extension ${ext}:`, err);
      }
    }
  }
}

function readPluginVersion(pkgJsonPath: string): string | null {
  try {
    // info 使用 fsPath 包裹路径以兼容 Windows 长路径
    const raw = readFileSync(fsPath(pkgJsonPath), 'utf-8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version ?? null;
  } catch {
    return null;
  }
}

function buildBundledPluginSources(pluginDirName: string): string[] {
  return app.isPackaged
    ? [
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
      ]
    : [
        // info 开发模式下优先使用 app.getAppPath()，回退到 process.cwd()
        join(app.getAppPath(), 'build', 'openclaw-plugins', pluginDirName),
        join(process.cwd(), 'build', 'openclaw-plugins', pluginDirName),
      ];
}

/**
 * Auto-upgrade all configured channel plugins before Gateway start.
 * - Packaged mode: uses bundled plugins from resources/ (includes deps)
 * - Dev mode: falls back to node_modules/ with pnpm-aware dep collection
 */
function ensureConfiguredPluginsUpgraded(configuredChannels: string[]): void {
  for (const channelType of configuredChannels) {
    const pluginInfo = CHANNEL_PLUGIN_MAP[channelType];
    if (!pluginInfo) continue;
    const { dirName, npmName } = pluginInfo;

    const targetDir = join(homedir(), '.openclaw', 'extensions', dirName);
    const targetManifest = join(targetDir, 'openclaw.plugin.json');
    // info 使用 fsPath 包裹路径以兼容 Windows 长路径
    const isInstalled = existsSync(fsPath(targetManifest));
    const installedVersion = isInstalled
      ? readPluginVersion(join(targetDir, 'package.json'))
      : null;

    // Try bundled sources first (packaged mode or if bundle-plugins was run)
    const bundledSources = buildBundledPluginSources(dirName);
    const bundledDir = bundledSources.find((dir) =>
      existsSync(fsPath(join(dir, 'openclaw.plugin.json'))),
    );

    if (bundledDir) {
      const sourceVersion = readPluginVersion(join(bundledDir, 'package.json'));
      // Install or upgrade if version differs or plugin not installed
      if (
        !isInstalled ||
        (sourceVersion &&
          installedVersion &&
          sourceVersion !== installedVersion)
      ) {
        logger.info(
          `[plugin] ${isInstalled ? 'Auto-upgrading' : 'Installing'} ${channelType} plugin${isInstalled ? `: ${installedVersion} → ${sourceVersion}` : `: ${sourceVersion}`} (bundled)`,
        );
        try {
          mkdirSync(fsPath(join(homedir(), '.openclaw', 'extensions')), {
            recursive: true,
          });
          safeRmSync(fsPath(targetDir));
          cpSyncSafe(bundledDir, targetDir);
          fixupPluginManifest(targetDir);
        } catch (err) {
          logger.warn(
            `[plugin] Failed to ${isInstalled ? 'auto-upgrade' : 'install'} ${channelType} plugin:`,
            err,
          );
        }
      } else if (isInstalled) {
        // info 版本相同时仍修正 manifest ID，防止旧安装未修正的情况
        fixupPluginManifest(targetDir);
      }
      continue;
    }

    // Dev mode fallback: copy from node_modules/ with pnpm dep resolution
    if (!app.isPackaged) {
      const npmPkgPath = resolvePluginNpmPackagePath(npmName);
      if (
        npmPkgPath &&
        existsSync(fsPath(join(npmPkgPath, 'openclaw.plugin.json')))
      ) {
        const sourceVersion = readPluginVersion(
          join(npmPkgPath, 'package.json'),
        );
        if (!sourceVersion) continue;
        // info 版本相同时仍修正 manifest ID，跳过复制但保留 fixup
        if (
          isInstalled &&
          installedVersion &&
          sourceVersion === installedVersion
        ) {
          fixupPluginManifest(targetDir);
          continue;
        }

        logger.info(
          `[plugin] ${isInstalled ? 'Auto-upgrading' : 'Installing'} ${channelType} plugin${isInstalled ? `: ${installedVersion} → ${sourceVersion}` : `: ${sourceVersion}`} (dev/node_modules)`,
        );
        try {
          mkdirSync(fsPath(join(homedir(), '.openclaw', 'extensions')), {
            recursive: true,
          });
          copyPluginFromNodeModules(npmPkgPath, targetDir, npmName);
          fixupPluginManifest(targetDir);
        } catch (err) {
          logger.warn(
            `[plugin] Failed to ${isInstalled ? 'auto-upgrade' : 'install'} ${channelType} plugin from node_modules:`,
            err,
          );
        }
      }
    }
  }
}

// ── 扫描全部 extensions 目录，修正已知的插件 ID 不一致 ────────────

/**
 * 扫描 ~/.openclaw/extensions/ 下所有插件目录，
 * 对每个包含 openclaw.plugin.json 的目录执行 fixupPluginManifest，
 * 修正 manifest ID 与入口文件导出 ID 的不一致。
 * 覆盖通过 OpenClaw CLI 等方式安装的插件（目录名可能不在 CHANNEL_PLUGIN_MAP 中）。
 */
function fixupAllExtensionManifests(): void {
  const extensionsRoot = join(homedir(), '.openclaw', 'extensions');
  // info 使用 fsPath 包裹路径以兼容 Windows 长路径
  if (!existsSync(fsPath(extensionsRoot))) return;

  let entries: string[];
  try {
    entries = readdirSync(fsPath(extensionsRoot), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return;
  }

  for (const dirName of entries) {
    const targetDir = join(extensionsRoot, dirName);
    const manifestPath = join(targetDir, 'openclaw.plugin.json');
    // info 使用 fsPath 包裹路径以兼容 Windows 长路径
    if (!existsSync(fsPath(manifestPath))) continue;

    try {
      fixupPluginManifest(targetDir);
    } catch (err) {
      logger.warn(`[plugin] Failed to fixup manifest for ${dirName}:`, err);
    }
  }
}

/**
 * 清理未配置频道的残留插件目录。
 * 用户删除频道配置后，对应插件扩展目录可能仍存在于 ~/.openclaw/extensions/，
 * Gateway 启动时会扫描残留插件，导致 manifest 与当前配置不一致或兼容性问题。
 */
function cleanupUnconfiguredChannelPlugins(
  configuredChannels: string[],
): boolean {
  let succeeded = true;
  const configuredSet = new Set(configuredChannels);

  for (const [channelType, pluginInfo] of Object.entries(CHANNEL_PLUGIN_MAP)) {
    if (configuredSet.has(channelType)) continue;
    const { dirName } = pluginInfo;
    const targetDir = join(homedir(), '.openclaw', 'extensions', dirName);
    if (!existsSync(fsPath(targetDir))) continue;

    logger.info(`[plugin] 清理未配置频道残留插件: ${channelType} (${dirName})`);
    try {
      safeRmSync(fsPath(targetDir));
    } catch (err) {
      logger.warn(`[plugin] 清理未配置频道插件失败 ${channelType}:`, err);
      succeeded = false;
    }
  }

  return succeeded;
}

/**
 * 清理未配置频道的插件安装元数据记录。
 * 元数据可能在目录已被删除后仍然残留（例如 2026.6.10 → 2026.7.1 迁移被中断后）。
 * OpenClaw 即使在频道未配置时也会校验已追踪的记录，因此每次启动都需同步清理，
 * 而不是将其隐藏在目录维护缓存之后。
 */
async function cleanupUnconfiguredChannelPluginInstallRecords(
  configuredChannels: string[],
): Promise<void> {
  const configuredSet = new Set(configuredChannels);
  for (const [channelType, { dirName }] of Object.entries(CHANNEL_PLUGIN_MAP)) {
    if (configuredSet.has(channelType)) continue;
    await removeTrustedOfficialPluginInstallRecord(dirName);
  }
}

/**
 * 确保扩展特定的包可以从共享的 dist/ chunk 中解析
 *
 * OpenClaw 的 Rollup 打包器在 dist/ 中创建共享 chunk（如 sticker-cache-*.js），
 * 这些 chunk 会急切地 import "grammy"。ESM bare specifier 解析从导入文件目录向上查找：
 *   dist/node_modules/ → openclaw/node_modules/ → …
 * 但不会搜索 dist/extensions/telegram/node_modules/。
 *
 * NODE_PATH 仅对 CJS require() 有效，对 ESM import 语句无效。
 *
 * 修复方案：在 openclaw/node_modules/ 中创建符号链接，指向
 * dist/extensions/<ext>/node_modules/ 中的包。这使得标准 ESM
 * 解析算法能找到它们。skip-if-exists 避免覆盖 openclaw 自身的依赖（优先级更高）。
 */

// info 缓存标记，避免每次启动 Gateway 时重复扫描和链接
let _extensionDepsLinked = false;

/**
 * 重置扩展依赖链接缓存，使下次 ensureExtensionDepsResolvable() 调用重新扫描和链接。
 * 在每次 Gateway 启动前调用，以检测新安装的扩展。
 */
export function resetExtensionDepsLinked(): void {
  _extensionDepsLinked = false;
}

function ensureExtensionDepsResolvable(openclawDir: string): void {
  // info 已链接过则跳过，避免重复扫描
  if (_extensionDepsLinked) return;

  // info 开发模式下清理之前运行残留的影子 node_modules 目录
  // 旧版 linkExtensionDepsFromProjectRoot 会创建 openclaw/node_modules/ 影子目录
  // 阻断 ESM 向上查找到 pnpm 虚拟存储根，导致 Cannot find module 错误
  if (!app.isPackaged) {
    const staleNM = join(openclawDir, 'node_modules');
    if (existsSync(staleNM)) {
      try {
        safeRmSync(staleNM);
        logger.info(
          '[extension-deps] Cleaned up stale openclaw/node_modules shadow directory',
        );
      } catch (err) {
        logger.warn(
          '[extension-deps] Failed to clean up stale openclaw/node_modules:',
          err,
        );
      }
    }
  }

  // info 以下逻辑在开发和打包模式下都执行
  // 开发模式下 dist/extensions/*/node_modules/ 不存在，symlink 循环自然跳过
  const extDir = join(openclawDir, 'dist', 'extensions');
  const topNM = join(openclawDir, 'node_modules');
  let linkedCount = 0;

  // info 打包模式下创建 node_modules/openclaw 自引用符号链接
  // 使 OpenClaw 内部模块解析（如 require('openclaw/...')）能正确指向 runtime 目录
  if (app.isPackaged) {
    const selfLink = join(topNM, 'openclaw');
    try {
      if (!existsSync(selfLink)) {
        mkdirSync(topNM, { recursive: true });
        symlinkSync(openclawDir, selfLink, 'junction');
        linkedCount += 1;
      }
    } catch (err) {
      logger.warn(
        `[plugin] 创建 OpenClaw 自引用符号链接失败: ${selfLink}`,
        err,
      );
    }
  }

  try {
    if (!existsSync(extDir)) return;

    for (const ext of readdirSync(extDir, { withFileTypes: true })) {
      if (!ext.isDirectory()) continue;
      const extNM = join(extDir, ext.name, 'node_modules');
      if (!existsSync(extNM)) continue;

      for (const pkg of readdirSync(extNM, { withFileTypes: true })) {
        if (pkg.name === '.bin') continue;

        if (pkg.name.startsWith('@')) {
          // info 作用域包 — 遍历子条目
          const scopeDir = join(extNM, pkg.name);
          let scopeEntries;
          try {
            scopeEntries = readdirSync(scopeDir, { withFileTypes: true });
          } catch {
            continue;
          }
          for (const sub of scopeEntries) {
            if (!sub.isDirectory()) continue;
            const dest = join(topNM, pkg.name, sub.name);
            if (existsSync(dest)) continue;
            try {
              mkdirSync(join(topNM, pkg.name), { recursive: true });
              symlinkSync(join(scopeDir, sub.name), dest, 'junction');
              linkedCount++;
            } catch {
              // skip on error — non-fatal
            }
          }
        } else {
          const dest = join(topNM, pkg.name);
          if (existsSync(dest)) continue;
          try {
            mkdirSync(topNM, { recursive: true });
            symlinkSync(join(extNM, pkg.name), dest, 'junction');
            linkedCount++;
          } catch {
            // skip on error — non-fatal
          }
        }
      }
    }

    // info 打包模式下从项目 node_modules 预填充扩展依赖
    // 开发模式下 pnpm 虚拟存储已原生支持 ESM 解析，无需预填充
    // 参考 无 linkExtensionDepsFromProjectRoot 函数
    if (app.isPackaged) {
      linkedCount += linkExtensionDepsFromProjectRoot(extDir, topNM);
    }
  } catch {
    // extensions 目录可能不存在或不可读 — 非致命
  }

  if (linkedCount > 0) {
    logger.info(
      `[extension-deps] Linked ${linkedCount} extension packages into ${topNM}`,
    );
  }

  // info 标记已完成链接，后续调用直接跳过
  _extensionDepsLinked = true;
}

/**
 * 为没有 node_modules 但声明了 dependencies 的内置扩展预填充运行时依赖
 *
 * 机制说明：
 * OpenClaw Gateway 启动时检查 hasAllDependencySentinels，搜索路径包括：
 *   1) <openclawDir>/node_modules/<dep>/
 *   2) <openclawDir>/dist/extensions/<ext>/node_modules/<dep>/
 * 在 pnpm 开发模式下，内置扩展没有自带 node_modules，且 Windows 上找不到 npm。
 *
 * 解决方案：在 Gateway 启动前，从项目 node_modules 复制依赖到两个位置：
 *   1. openclaw/node_modules/<dep>/ — 供 hasDependencySentinel + 共享 chunk ESM 解析
 *   2. dist/extensions/<ext>/node_modules/<dep>/ — 供扩展自身解析
 * 使用 cpSync 而非 symlinkSync，因为 Windows 符号链接需要管理员权限
 */
function linkExtensionDepsFromProjectRoot(
  extDir: string,
  topNM: string,
): number {
  let linkedCount = 0;

  // info 获取项目根目录的 node_modules
  const unresolvedOpenClawDir = getOpenClawDir();
  const projectRoot = path.resolve(join(unresolvedOpenClawDir, '..', '..'));
  const projectNM = join(projectRoot, 'node_modules');

  // info 强制日志：确认函数被调用
  logger.info(
    `[extension-deps] linkExtensionDepsFromProjectRoot called: extDir=${extDir}, topNM=${topNM}, projectNM=${projectNM}`,
  );

  if (!existsSync(projectNM)) {
    logger.warn(
      `[extension-deps] Project node_modules not found at ${projectNM}`,
    );
    return 0;
  }

  if (!existsSync(extDir)) {
    logger.warn(`[extension-deps] extDir not found: ${extDir}`);
    return 0;
  }

  // info 遍历所有内置扩展，为缺少 node_modules 的扩展填充依赖
  for (const ext of readdirSync(extDir, { withFileTypes: true })) {
    if (!ext.isDirectory()) continue;

    // info 先读取扩展的 package.json 获取 dependencies
    const pkgJsonPath = join(extDir, ext.name, 'package.json');
    if (!existsSync(pkgJsonPath)) continue;

    let pkgJson: { dependencies?: Record<string, string> };
    try {
      pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    } catch {
      continue;
    }

    if (!pkgJson.dependencies || Object.keys(pkgJson.dependencies).length === 0)
      continue;

    // info 检查扩展是否已有完整的依赖（所有声明的依赖都已存在于 node_modules 中）
    const extNM = join(extDir, ext.name, 'node_modules');
    const declaredDeps = Object.keys(pkgJson.dependencies);
    const allDepsPresent =
      existsSync(extNM) &&
      declaredDeps.every((dep: string) => {
        const depParts = dep.split('/');
        return dep.startsWith('@')
          ? existsSync(join(extNM, depParts[0], depParts[1]))
          : existsSync(join(extNM, dep));
      });
    if (allDepsPresent) continue;

    logger.info(
      `[extension-deps] Populating deps for ${ext.name}: ${Object.keys(pkgJson.dependencies).join(', ')}`,
    );

    // info 为扩展创建 node_modules
    mkdirSync(extNM, { recursive: true });

    for (const depName of Object.keys(pkgJson.dependencies)) {
      const sourcePath = join(projectNM, depName);
      if (!existsSync(sourcePath)) {
        logger.info(
          `[extension-deps] ${depName} not found in project node_modules`,
        );
        continue;
      }

      // info 1. 复制到 openclaw/node_modules/（供 hasDependencySentinel + 共享 chunk）
      const topDest = join(topNM, depName);
      if (!existsSync(topDest)) {
        try {
          mkdirSync(dirname(topDest), { recursive: true });
          cpSync(sourcePath, topDest, { recursive: true, dereference: true });
          linkedCount++;
        } catch (err) {
          logger.warn(
            `[extension-deps] Failed to copy ${depName} to topNM: ${err}`,
          );
        }
      }

      // info 2. 复制到 dist/extensions/<ext>/node_modules/（供扩展自身解析）
      const extDest = join(extNM, depName);
      if (!existsSync(extDest)) {
        try {
          mkdirSync(dirname(extDest), { recursive: true });
          cpSync(sourcePath, extDest, { recursive: true, dereference: true });
          linkedCount++;
        } catch (err) {
          logger.warn(
            `[extension-deps] Failed to copy ${depName} to extNM: ${err}`,
          );
        }
      }
    }
  }

  if (linkedCount > 0) {
    logger.info(`[extension-deps] Populated ${linkedCount} dependency entries`);
  }

  return linkedCount;
}

// ── Pre-launch sync ──────────────────────────────────────────────

export async function syncGatewayConfigBeforeLaunch(
  appSettings: OpenClawControl,
): Promise<void> {
  // info 重置扩展依赖链接缓存，使新安装的扩展在下次 Gateway 启动时被检测到
  resetExtensionDepsLinked();

  await syncProxyConfigToOpenClaw(appSettings, {
    preserveExistingWhenDisabled: true,
  });

  try {
    await sanitizeOpenClawConfig();
  } catch (err) {
    logger.warn('Failed to sanitize openclaw.json:', err);
  }

  try {
    await cleanupDanglingWeChatPluginState();
  } catch (err) {
    logger.warn(
      'Failed to clean dangling WeChat plugin state before launch:',
      err,
    );
  }

  // Remove stale copies of built-in extensions (Discord, Telegram) that
  // override OpenClaw's working built-in plugins and break channel loading.
  try {
    cleanupStaleBuiltInExtensions();
  } catch (err) {
    logger.warn('Failed to clean stale built-in extensions:', err);
  }

  // info 在 Gateway 启动前自动升级已安装的插件，
  // 使插件 manifest ID 与 sanitize 写入配置的值一致。
  // 读取一次配置，同时用于 listConfiguredChannels 和 plugins.allow
  try {
    const rawCfg = await readOpenClawConfig();
    const configuredChannels = await listConfiguredChannelsFromConfig(rawCfg);

    // info 同时确保 plugins.allow 中引用的插件也已安装，
    // 即使它们还没有 channels.X 配置段（例如通过 plugins.allow 添加的 qqbot）
    try {
      const allowList = Array.isArray(rawCfg.plugins?.allow)
        ? (rawCfg.plugins!.allow as string[])
        : [];
      // info 插件 ID 到频道类型的映射
      const pluginIdToChannel: Record<string, string> = {};
      for (const [channelType, info] of Object.entries(CHANNEL_PLUGIN_MAP)) {
        pluginIdToChannel[info.dirName] = channelType;
      }

      // info feishu 插件有多个可能的 ID
      pluginIdToChannel['openclaw-lark'] = 'feishu';
      pluginIdToChannel['feishu-openclaw-plugin'] = 'feishu';

      for (const pluginId of allowList) {
        const channelType = pluginIdToChannel[pluginId] ?? pluginId;
        if (
          CHANNEL_PLUGIN_MAP[channelType] &&
          !configuredChannels.includes(channelType)
        ) {
          configuredChannels.push(channelType);
        }
      }
    } catch (err) {
      logger.warn(
        '[plugin] Failed to augment channel list from plugins.allow:',
        err,
      );
    }

    ensureConfiguredPluginsUpgraded(configuredChannels);
    cleanupUnconfiguredChannelPlugins(configuredChannels);
    // info 即使插件维护缓存命中也必须刷新信任安装元数据，
    // 否则 WhatsApp 等官方外部插件运行时 openKeyedStore 会失败。
    await cleanupUnconfiguredChannelPluginInstallRecords(configuredChannels);
    await repairTrustedOfficialPluginInstallRecords();
  } catch (err) {
    logger.warn('Failed to auto-upgrade plugins:', err);
  }

  // 扫描 ~/.openclaw/extensions/ 下所有插件目录，
  // 修正已知插件的 manifest/入口 ID 不一致问题（如 qqbot 导出 "openclaw-qqbot" 但 manifest 是 "qqbot"）。
  // 这覆盖了通过 OpenClaw CLI 或其他方式安装的插件（目录名可能不在 CHANNEL_PLUGIN_MAP 中）。
  try {
    fixupAllExtensionManifests();
  } catch (err) {
    logger.warn('Failed to fixup all extension manifests:', err);
  }

  // info 批量同步 gateway token、浏览器配置和会话空闲时间，合并为一次读写周期
  try {
    await batchSyncConfigFields(appSettings.gatewayToken);
  } catch (err) {
    logger.warn('Failed to batch-sync config fields to openclaw.json:', err);
  }

  try {
    await syncAllProviderAuthToRuntime();
    await syncAgentModelsToRuntime();
  } catch (err) {
    logger.warn(
      'Failed to sync provider auth or agent models before launch:',
      err,
    );
  }

  // 清理逃逸的技能符号链接（workaround for openclaw/openclaw#59219）
  // 使用预启动维护缓存避免每次启动都执行
  try {
    const { cleanupAgentsSymlinkedSkills, cleanupStalePluginRuntimeDeps } =
      await import('./skills-symlink-cleanup');
    const {
      runCachedPrelaunchMaintenanceTask,
      buildPrelaunchMaintenanceCacheKey,
    } = await import('./prelaunch-maintenance-cache');

    const skillsResult = runCachedPrelaunchMaintenanceTask(
      'skills-symlink-cleanup',
      () =>
        buildPrelaunchMaintenanceCacheKey({
          task: 'skills-symlink-cleanup',
          openclawDir: getOpenClawResolvedDir(),
        }),
      () => (cleanupAgentsSymlinkedSkills().failed ?? 0) === 0,
    );
    if (skillsResult.executed && skillsResult.reason === 'cache-miss') {
      logger.info('[prelaunch] 执行了技能符号链接清理');
    }

    const depsResult = runCachedPrelaunchMaintenanceTask(
      'runtime-deps-cleanup',
      () =>
        buildPrelaunchMaintenanceCacheKey({
          task: 'runtime-deps-cleanup',
          openclawDir: getOpenClawResolvedDir(),
        }),
      () => (cleanupStalePluginRuntimeDeps().failed ?? 0) === 0,
    );
    if (depsResult.executed && depsResult.reason === 'cache-miss') {
      logger.info('[prelaunch] 执行了插件运行时依赖缓存清理');
    }
  } catch (err) {
    logger.warn('Failed to cleanup skills symlinks:', err);
  }
}

async function loadProviderEnv(): Promise<{
  providerEnv: Record<string, string>;
  loadedProviderKeyCount: number;
}> {
  const providerEnv: Record<string, string> = {};
  const providerTypes = getKeyableProviderTypes();
  let loadedProviderKeyCount = 0;

  try {
    const defaultProviderId = await getDefaultProvider();
    if (defaultProviderId) {
      const defaultProvider = await getProvider(defaultProviderId);
      const defaultProviderType = defaultProvider?.type;
      const defaultProviderKey = await getApiKey(defaultProviderId);
      if (defaultProviderType && defaultProviderKey) {
        const envVar = getProviderEnvVar(defaultProviderType);
        if (envVar) {
          providerEnv[envVar] = defaultProviderKey;
          loadedProviderKeyCount++;
        }
      }
    }
  } catch (err) {
    logger.warn(
      'Failed to load default provider key for environment injection:',
      err,
    );
  }

  for (const providerType of providerTypes) {
    try {
      const key = await getApiKey(providerType);
      if (key) {
        const envVar = getProviderEnvVar(providerType);
        if (envVar) {
          providerEnv[envVar] = key;
          loadedProviderKeyCount++;
        }
      }
    } catch (err) {
      logger.warn(`Failed to load API key for ${providerType}:`, err);
    }
  }

  return { providerEnv, loadedProviderKeyCount };
}

async function resolveChannelStartupPolicy(): Promise<{
  skipChannels: boolean;
  channelStartupSummary: string;
}> {
  try {
    // info 使用 readOpenClawConfig + listConfiguredChannelsFromConfig 避免重复读取配置
    const rawCfg = await readOpenClawConfig();
    const configuredChannels = await listConfiguredChannelsFromConfig(rawCfg);
    if (configuredChannels.length === 0) {
      return {
        skipChannels: true,
        channelStartupSummary: 'skipped(no configured channels)',
      };
    }

    return {
      skipChannels: false,
      channelStartupSummary: `enabled(${configuredChannels.join(',')})`,
    };
  } catch (error) {
    logger.warn(
      'Failed to determine configured channels for gateway launch:',
      error,
    );
    return {
      skipChannels: false,
      channelStartupSummary: 'enabled(unknown)',
    };
  }
}

/**
 * 解析运行时可用的外部 codex 可执行文件。
 * info codex 不再随安装包内置，由「编码 CLI 工具/下载中心」经 mise 安装到 shim 目录；
 * info 找到后供网关以 OPENCLAW_CODEX_APP_SERVER_BIN 注入，OpenClaw Codex 扩展据此启动 app-server。
 */
function resolveExternalCodexBinary(): string | null {
  const names = process.platform === 'win32' ? ['codex.exe', 'codex.cmd'] : ['codex'];
  for (const dir of [getMiseShimsDir(), getRuntimeBinDir()]) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

export async function prepareGatewayLaunchContext(
  port: number,
): Promise<GatewayLaunchContext> {
  runOpenClawPrelaunchMaintenance();
  const openclawDir = getOpenClawDir();
  const entryScript = getOpenClawEntryPath();

  if (!isOpenClawPresent()) {
    throw new Error(`OpenClaw package not found at: ${openclawDir}`);
  }

  // info 在 2026.7.1 迁移前创建安全快照，迁移失败时可回滚
  try {
    const snapshot = await ensureOpenClaw2026_7_1UpgradeSnapshot();
    if (snapshot.status === 'created') {
      logger.info(
        `[upgrade] Created OpenClaw 2026.7.1 pre-migration snapshot (${snapshot.files.length} files): ${snapshot.snapshotDir}`,
      );
    }
  } catch (error) {
    // OpenClaw 也维护迁移专属备份，快照写入失败时仍保留启动能力
    logger.warn(
      '[upgrade] Failed to create OpenClaw 2026.7.1 pre-migration snapshot:',
      error,
    );
  }

  // info 隔离冲突的遗留 update-check 状态，避免状态迁移警告阻塞 Gateway 就绪
  try {
    const cleanup = await quarantineLegacyUpdateCheckState();
    if (cleanup.status === 'quarantined') {
      logger.info(
        `[upgrade] Quarantined legacy update-check state: ${cleanup.sourcePath} → ${cleanup.backupPath}`,
      );
    }
  } catch (error) {
    // 隔离失败不阻断启动，OpenClaw 自身迁移会继续处理
    logger.warn(
      '[upgrade] Failed to quarantine legacy update-check state:',
      error,
    );
  }

  const appSettings = await OpenClawControlModel.query();
  await syncGatewayConfigBeforeLaunch(appSettings);

  // 移除 OpenClaw chat-first BOOTSTRAP.md，使会话正常启动
  try {
    const { removeChatFirstBootstrapFiles } =
      await import('../utils/openclaw-workspace');
    await removeChatFirstBootstrapFiles();
  } catch {
    // 非关键路径，忽略错误
  }

  if (!existsSync(entryScript)) {
    throw new Error(`OpenClaw entry script not found at: ${entryScript}`);
  }

  const gatewayArgs = [
    'gateway',
    '--port',
    String(port),
    '--token',
    appSettings.gatewayToken,
    '--allow-unconfigured',
  ];
  const mode = app.isPackaged ? 'packaged' : 'dev';

  const platform = process.platform;
  const arch = process.arch;
  const target = `${platform}-${arch}`;
  const binPath = app.isPackaged
    ? path.join(process.resourcesPath, 'bin')
    : path.join(app.getAppPath(), 'resources', 'bin', target);
  const binPathExists = existsSync(binPath);

  const { providerEnv, loadedProviderKeyCount } = await loadProviderEnv();
  const { skipChannels, channelStartupSummary } =
    await resolveChannelStartupPolicy();
  const uvEnv = await getUvMirrorEnv();
  const proxyEnv = buildProxyEnv(appSettings);
  const resolvedProxy = resolveProxySettings(appSettings);
  const proxySummary = appSettings.proxyEnabled
    ? `http=${resolvedProxy.httpProxy || '-'}, https=${resolvedProxy.httpsProxy || '-'}, all=${resolvedProxy.allProxy || '-'}`
    : 'disabled';

  // info 使用解构赋值移除 NODE_OPTIONS，避免继承主进程的 Node 调试参数
  const { NODE_OPTIONS: _ignoreNodeOptions, ...baseEnv } = process.env;
  void _ignoreNodeOptions;
  const baseEnvRecord = baseEnv as Record<string, string | undefined>;
  // info PATH 前缀注入：先 uv（binPath），再 mise node 目录（openclaw 引擎内部
  // spawn node/npm/npx 时命中 mise 托管版本；内置 node 移除后依赖此注入）
  const pathPrefixes: string[] = [];
  if (binPathExists) pathPrefixes.push(binPath);
  const miseNodeBinDir = getMiseNodeBinDir();
  if (miseNodeBinDir && existsSync(miseNodeBinDir)) {
    pathPrefixes.push(miseNodeBinDir);
  }
  // info 追加运行时二进制目录（mise.exe 宿主所在）：codex 等经 mise 安装的工具 shim
  // info 执行时需在 PATH 上找到 mise.exe 才能分发到真实安装版本
  const runtimeBinDir = getRuntimeBinDir();
  if (existsSync(join(runtimeBinDir, process.platform === 'win32' ? 'mise.exe' : 'mise'))) {
    pathPrefixes.push(runtimeBinDir);
  }
  let baseEnvPatched = baseEnvRecord;
  for (const dir of pathPrefixes) {
    baseEnvPatched = prependPathEntry(baseEnvPatched, dir).env;
  }
  const forkEnv: Record<string, string | undefined> = {
    ...stripSystemdSupervisorEnv(baseEnvPatched),
    ...providerEnv,
    ...uvEnv,
    ...proxyEnv,
    // info mise 隔离环境：使网关内 codex 等 mise 工具 shim 能定位到应用私有安装目录
    ...getBinaryExecutionEnv(),
    OPENCLAW_GATEWAY_TOKEN: appSettings.gatewayToken,
    OPENCLAW_SKIP_CHANNELS: skipChannels ? '1' : '',
    OPENCLAW_NO_RESPAWN: '1',
    // 关闭 OpenClaw 的交互式 shell 环境快照。Gateway 作为 Electron utilityProcess 运行时，
    // process.execPath 是 Electron 二进制，OpenClaw 会在 sanitized login shell 中通过
    // process.execPath -e <script> 捕获 shell env（剥离 ELECTRON_RUN_AS_NODE），Electron 随后
    // 把脚本当作 app path，弹出 "Unable to find Electron app at <cwd>/const safe = new Set(...)"。
    // 关闭快照可避免该 broken spawn，exec 工具回退到 Gateway launch env。
    OPENCLAW_EXEC_SHELL_SNAPSHOT: '0',
  };

  // info codex 改运行时按需安装：若已通过下载中心安装（mise shim 存在），
  // info 注入外部 codex 路径，使 OpenClaw Codex 扩展绕过内置 managed 解析、直接使用它
  const externalCodex = resolveExternalCodexBinary();
  if (externalCodex) {
    forkEnv.OPENCLAW_CODEX_APP_SERVER_BIN = externalCodex;
  }

  // info 确保扩展特定的包（如 telegram 扩展的 grammy）可以通过
  // openclaw/node_modules/ 中的符号链接被共享 dist/ chunk 解析。
  // NODE_PATH 对 ESM import 无效，必须使用符号链接。
  ensureExtensionDepsResolvable(openclawDir);

  return {
    appSettings,
    openclawDir,
    entryScript,
    gatewayArgs,
    forkEnv,
    mode,
    binPathExists,
    loadedProviderKeyCount,
    proxySummary,
    channelStartupSummary,
  };
}
