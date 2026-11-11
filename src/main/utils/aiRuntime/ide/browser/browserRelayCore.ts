// info Yuna Browser Relay 主进程侧：扩展安装、状态探活与常用浏览器识别
// info 扩展以独立目录安装，避免 OMP 自更新覆盖 Yuna 品牌；服务由 IDE worker 启动

import { access, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { app, shell } from 'electron';

import { detectDefaultBrowser } from './browserRelayBrowser';

import {
  BROWSER_RELAY_EXTENSION_DIR_NAME,
  DEFAULT_BROWSER_RELAY_URL,
  type BrowserRelayBrowserInfo,
  type BrowserRelayStatus,
} from '../../../../../shared/ide/browserRelay';

/** 扩展文件名（与 OMP relay 扩展一致） */
const EXTENSION_FILES = ['background.js', 'manifest.json', 'options.html', 'options.js', 'LICENSE'] as const;

/** relay 探活超时（毫秒） */
const RELAY_PROBE_TIMEOUT_MS = 1500;

/** 扩展安装目录（Yuna userData 下独立目录） */
export function resolveBrowserRelayExtensionDir(): string {
  return path.join(app.getPath('userData'), BROWSER_RELAY_EXTENSION_DIR_NAME);
}

/** 扩展资源目录（开发走仓库 resources，生产走 resourcesPath） */
export function resolveBrowserRelayExtensionSourceDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'browser-relay-extension');
  }
  return path.join(process.cwd(), 'resources', 'browser-relay-extension');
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

/** 读取已安装扩展版本（manifest.version_name） */
async function readInstalledExtensionVersion(dir: string): Promise<string | undefined> {
  try {
    const raw = await readFile(path.join(dir, 'manifest.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && 'version_name' in parsed) {
      const value = (parsed as { version_name?: unknown }).version_name;
      return typeof value === 'string' ? value : undefined;
    }
  } catch {
    // 缺失/损坏按未安装处理
  }
  return undefined;
}

/** 是否已安装 Yuna 扩展（仅检查本地文件，不启动 worker/中继） */
export async function isBrowserRelayExtensionInstalled(): Promise<boolean> {
  return (await readInstalledExtensionVersion(resolveBrowserRelayExtensionDir())) !== undefined;
}

/** relay `/json/version` 探活结果 */
interface RelayProbeResult {
  running: boolean;
  connected: boolean;
  relayVersion?: string;
  extensionVersion?: string;
}

/** 探测 relay 服务与扩展连接状态 */
async function probeRelayService(): Promise<RelayProbeResult> {
  try {
    const response = await fetch(`${DEFAULT_BROWSER_RELAY_URL}/json/version`, {
      signal: AbortSignal.timeout(RELAY_PROBE_TIMEOUT_MS),
    });
    let body: Record<string, unknown> = {};
    try {
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === 'object') {
        body = parsed as Record<string, unknown>;
      }
    } catch {
      // 非 JSON 响应按无版本处理
    }
    const relayVersion =
      typeof body.ompRelayVersion === 'string' ? body.ompRelayVersion : undefined;
    const extensionVersion =
      typeof body.ompExtensionVersion === 'string' ? body.ompExtensionVersion : undefined;
    return {
      running: response.status === 200 || response.status === 503,
      connected: response.status === 200,
      ...(relayVersion ? { relayVersion } : {}),
      ...(extensionVersion ? { extensionVersion } : {}),
    };
  } catch {
    return { running: false, connected: false };
  }
}

/** 构建 relay 状态快照 */
export async function readBrowserRelayStatus(engineVersion?: string): Promise<BrowserRelayStatus> {
  const extensionDir = resolveBrowserRelayExtensionDir();
  const installedVersion = await readInstalledExtensionVersion(extensionDir);
  const probe = await probeRelayService();
  const browser = await detectDefaultBrowser();
  const installed = installedVersion !== undefined;
  return {
    service: {
      url: DEFAULT_BROWSER_RELAY_URL,
      running: probe.running,
      connected: probe.connected,
      ...(probe.relayVersion ? { relayVersion: probe.relayVersion } : {}),
      ...(probe.extensionVersion ? { extensionVersion: probe.extensionVersion } : {}),
    },
    extension: {
      installed,
      ...(installedVersion ? { version: installedVersion } : {}),
      dir: extensionDir,
      needsUpdate:
        installed &&
        typeof engineVersion === 'string' &&
        engineVersion.length > 0 &&
        installedVersion !== engineVersion,
    },
    browser,
    ...(engineVersion ? { engineVersion } : {}),
  };
}

/**
 * 安装/更新 Yuna Browser Relay 扩展。
 * 扩展文件从随包 resources 读取，manifest/background 用引擎版本盖章。
 */
export async function installBrowserRelayExtension(engineVersion: string): Promise<string> {
  if (!engineVersion) {
    throw new Error('IDE worker 未就绪，无法获取引擎版本');
  }
  const sourceDir = resolveBrowserRelayExtensionSourceDir();
  const targetDir = resolveBrowserRelayExtensionDir();
  if (!(await pathExists(sourceDir))) {
    throw new Error(`扩展资源缺失: ${sourceDir}`);
  }
  await mkdir(targetDir, { recursive: true });

  const manifestRaw = await readFile(path.join(sourceDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
  manifest.version_name = engineVersion;
  await writeFile(
    path.join(targetDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, '\t')}\n`,
    'utf8',
  );

  const backgroundRaw = await readFile(path.join(sourceDir, 'background.js'), 'utf8');
  const background = backgroundRaw.startsWith('const OMP_INSTALL_VERSION =')
    ? backgroundRaw
    : `const OMP_INSTALL_VERSION = ${JSON.stringify(engineVersion)};\n${backgroundRaw}`;
  await writeFile(path.join(targetDir, 'background.js'), background, 'utf8');

  for (const name of EXTENSION_FILES) {
    if (name === 'manifest.json' || name === 'background.js') {
      continue;
    }
    await copyFile(path.join(sourceDir, name), path.join(targetDir, name));
  }
  await cp(path.join(sourceDir, 'icons'), path.join(targetDir, 'icons'), {
    recursive: true,
  });
  return targetDir;
}

/** 打开常用浏览器扩展管理页；返回是否成功 */
export async function openBrowserExtensionsPage(browser: BrowserRelayBrowserInfo): Promise<boolean> {
  if (!browser.extensionsUrl) {
    return false;
  }
  if (browser.exePath) {
    const { spawn } = await import('node:child_process');
    const child = spawn(browser.exePath, [browser.extensionsUrl], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return true;
  }
  try {
    await shell.openExternal(browser.extensionsUrl);
    return true;
  } catch {
    return false;
  }
}

/** 打开扩展安装目录；返回是否成功 */
export async function openBrowserRelayExtensionFolder(): Promise<boolean> {
  const targetDir = resolveBrowserRelayExtensionDir();
  const error = await shell.openPath(targetDir);
  return error.length === 0;
}

// info 保留检测入口导出，调用方可从 core 统一引用
export { detectDefaultBrowser } from './browserRelayBrowser';
