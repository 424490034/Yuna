// info Yuna Browser Relay 主进程侧：扩展安装、状态探活、升级判定与常用浏览器识别
// info 扩展安装在用户数据目录，安装与 relay 自更新共用同一目录；版本以脚本戳为准

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { app, shell } from 'electron';

import { detectDefaultBrowser } from './browserRelayBrowser';
// info 中继目标浏览器偏好：browser.relayBrowser 指定 install/打开扩展页使用的浏览器
import { readCapabilitySettings } from '../settings/capabilitySettingsCore';
// info 待生效重载标记：写盘成功但扩展尚未重载时供状态展示
import { isBrowserRelayReloadPending } from './browserRelayReloadState';
import {
  describeStaleBlankRelayTabs,
  selectStaleBlankRelayTabs,
  selectWithheldRelayTabs,
  type RelayTabSnapshot,
  type WithheldRelayTab,
} from './browserRelayTabs';
import {
  readInstalledRelayExtensionInfo,
  writeRelayExtensionFiles,
} from './browserRelayExtensionFiles';
import { reclaimStaleBlankRelayTabs } from './browserRelayReclaim';
import {
  classifyRelayProbeResponse,
  isRelayExtensionProtocolCompatible,
  isRelayVersionMismatch,
  UNREACHABLE_RELAY_PROBE,
  type RelayProbeSnapshot,
} from '../../../ai/tools/ide/worker/browserRelayState';
import {
  isRelayExtensionVersionOlder,
  planRelayExtensionUpgrade,
} from '../../../ai/tools/ide/worker/browserRelayUpgrade';
import { readBrowserRelayV2Status } from './v2/status';

import {
  BROWSER_RELAY_EXTENSION_DIR_NAME,
  DEFAULT_BROWSER_RELAY_URL,
  type BrowserRelayBrowserInfo,
  type BrowserRelayStatus,
} from '../../../../../shared/ide/browserRelay';
import { readRelayEndpoint, resolveRelaySharedDir } from './v2/runtime';

/** relay 探活超时（毫秒） */
const RELAY_PROBE_TIMEOUT_MS = 1500;

/** 解析当前 relay 端点：优先动态发现文件，缺失时回退旧固定端口 */
async function resolveActiveRelayUrl(explicit?: string): Promise<string> {
  if (explicit) {
    return explicit;
  }
  const discovery = await readRelayEndpoint(resolveRelaySharedDir());
  return discovery.info ? `http://127.0.0.1:${discovery.info.port}` : DEFAULT_BROWSER_RELAY_URL;
}

/** 扩展安装目录（Yuna userData 下独立目录） */
export function resolveBrowserRelayExtensionDir(): string {
  return path.join(app.getPath('userData'), BROWSER_RELAY_EXTENSION_DIR_NAME);
}

/** 扩展资源目录（弹出式源；开发走仓库 resources，生产走 resourcesPath） */
export function resolveBrowserRelayExtensionSourceDir(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'download-extension');
  }
  return path.join(process.cwd(), 'resources', 'download-extension');
}

/**
 * 解析当前应用构建标识：宿主版本 + 可选提交号。
 * 扩展安装戳写入该值，应用升级但引擎版本不变时仍可驱动重写/重载。
 */
export function resolveBrowserRelayEngineBuild(): string {
  const version =
    typeof app.getVersion === 'function' ? app.getVersion().trim() : '';
  const commit = (process.env.YUNA_BUILD_COMMIT ?? '').trim();
  if (version && commit) {
    return `${version}+${commit}`;
  }
  return commit || version;
}

/** 探活 relay 服务与扩展连接状态 */
export async function probeRelayService(
  relayUrl: string = DEFAULT_BROWSER_RELAY_URL,
): Promise<RelayProbeSnapshot> {
  try {
    const response = await fetch(`${relayUrl}/json/version`, {
      signal: AbortSignal.timeout(RELAY_PROBE_TIMEOUT_MS),
    });
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // 非 JSON 响应按无版本处理
    }
    return classifyRelayProbeResponse(response.status, body);
  } catch {
    return UNREACHABLE_RELAY_PROBE;
  }
}

/** relay 标签快照探测结果 */
interface RelayTabProbeResult {
  /** 可驱动标签总数 */
  total: number;
  /** 停在空白页的陈旧标签 */
  staleBlank: RelayTabSnapshot[];
  /** 停在扣留页面（PDF 查看器/其他扩展页等）的标签 */
  withheld: WithheldRelayTab[];
}

/** 探活 relay 标签列表（失败按无标签处理，不阻塞状态查询） */
async function probeRelayTabs(
  relayUrl: string = DEFAULT_BROWSER_RELAY_URL,
): Promise<RelayTabProbeResult> {
  try {
    const response = await fetch(`${relayUrl}/json/list`, {
      signal: AbortSignal.timeout(RELAY_PROBE_TIMEOUT_MS),
    });
    if (response.status !== 200) {
      return { total: 0, staleBlank: [], withheld: [] };
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // 非 JSON 响应按无标签处理
    }
    if (!Array.isArray(body)) {
      return { total: 0, staleBlank: [], withheld: [] };
    }
    return {
      total: body.length,
      staleBlank: selectStaleBlankRelayTabs(body),
      withheld: selectWithheldRelayTabs(body),
    };
  } catch {
    return { total: 0, staleBlank: [], withheld: [] };
  }
}

/** 是否已安装 Yuna 扩展（仅检查本地文件，不启动 worker/中继） */
export async function isBrowserRelayExtensionInstalled(): Promise<boolean> {
  const info = await readInstalledRelayExtensionInfo(resolveBrowserRelayExtensionDir());
  return info.installed;
}

/** 构建 relay 状态快照 */
export async function readBrowserRelayStatus(
  engineVersion?: string,
  options?: { relayUrl?: string; engineBuild?: string },
): Promise<BrowserRelayStatus> {
  const relayUrl = await resolveActiveRelayUrl(options?.relayUrl);
  const extensionDir = resolveBrowserRelayExtensionDir();
  const info = await readInstalledRelayExtensionInfo(extensionDir);
  const probe = await probeRelayService(relayUrl);
  let tabs = probe.connected ? await probeRelayTabs(relayUrl) : { total: 0, staleBlank: [], withheld: [] };
  // info 陈旧空白标签走同一链路真实关闭，再重新探活校验；失败不阻塞状态查询
  let staleBlankReclaimed = 0;
  if (tabs.staleBlank.length > 0) {
    const reclaim = await reclaimStaleBlankRelayTabs({
      relayUrl,
      tabs: tabs.staleBlank,
    });
    staleBlankReclaimed = reclaim.closed;
    if (reclaim.attempted > 0) {
      tabs = await probeRelayTabs(relayUrl);
    }
  }
  const preference = readCapabilitySettings().relayBrowser ?? 'auto';
  const browser = await detectDefaultBrowser(preference);
  const staleNote = describeStaleBlankRelayTabs(tabs.staleBlank);
  if (staleNote) {
    // info 陈旧空白标签恢复/关闭失败时留痕，便于后续排查
    console.warn(`[browserRelay] ${staleNote}`);
  }
  // info 调用方未提供引擎版本时用 relay 上报版本兜底，避免状态查询触发 worker 启动
  const effectiveEngineVersion = engineVersion || probe.relayVersion || '';
  const effectiveEngineBuild = options?.engineBuild ?? resolveBrowserRelayEngineBuild();
  const versionMismatch = isRelayVersionMismatch(
    probe.relayVersion,
    probe.extensionVersion,
  );
  const plan = planRelayExtensionUpgrade({
    engineVersion: effectiveEngineVersion,
    ...(effectiveEngineBuild ? { engineBuild: effectiveEngineBuild } : {}),
    ...(info.version ? { installedVersion: info.version } : {}),
    ...(info.build ? { installedBuild: info.build } : {}),
    ...(probe.extensionVersion ? { runningVersion: probe.extensionVersion } : {}),
    connected: probe.connected,
    ...(probe.relayProtocol === undefined ? {} : { relayProtocol: probe.relayProtocol }),
    ...(probe.extensionProtocol === undefined
      ? {}
      : { extensionProtocol: probe.extensionProtocol }),
  });
  const installedOutdated =
    info.installed && isRelayExtensionVersionOlder(info.version, effectiveEngineVersion);
  const needsUpdate =
    installedOutdated ||
    versionMismatch ||
    plan.action === 'upgrade' ||
    (info.installed && plan.action === 'reinstall');
  // info 包含“已写盘但重载未送达”的待生效标记，供界面提示重载/重启 Chrome
  const needsReload =
    versionMismatch ||
    plan.action === 'reload' ||
    plan.action === 'upgrade' ||
    isBrowserRelayReloadPending();
  // info v2 状态与旧扩展状态并列返回，旧 popup 迁移提示由状态层统一给出
  const v2 = await readBrowserRelayV2Status({
    userDataDir: app.getPath('userData'),
    legacyDir: extensionDir,
  });
  return {
    service: {
      url: relayUrl,
      running: probe.running,
      connected: probe.connected,
      versionMismatch,
      extensionNeedsReload: needsReload,
      protocolCompatible: isRelayExtensionProtocolCompatible(probe),
      ...(probe.relayVersion ? { relayVersion: probe.relayVersion } : {}),
      ...(probe.extensionVersion ? { extensionVersion: probe.extensionVersion } : {}),
      ...(probe.relayProtocol === undefined ? {} : { relayProtocol: probe.relayProtocol }),
      ...(probe.extensionProtocol === undefined
        ? {}
        : { extensionProtocol: probe.extensionProtocol }),
      ...(tabs.total > 0 ? { tabCount: tabs.total } : {}),
      ...(tabs.staleBlank.length > 0
        ? { staleBlankTabCount: tabs.staleBlank.length }
        : {}),
      ...(staleBlankReclaimed > 0
        ? { staleBlankReclaimedTabCount: staleBlankReclaimed }
        : {}),
      ...(tabs.withheld.length > 0
        ? { withheldTabCount: tabs.withheld.length }
        : {}),
    },
    extension: {
      installed: info.installed,
      ...(info.version ? { version: info.version } : {}),
      ...(info.scriptVersion ? { scriptVersion: info.scriptVersion } : {}),
      ...(info.manifestVersion ? { manifestVersion: info.manifestVersion } : {}),
      ...(info.build ? { build: info.build } : {}),
      dir: extensionDir,
      needsUpdate,
      needsReload,
      reloadCapable: plan.reloadCapable,
    },
    upgrade: {
      action: plan.action,
      reason: plan.reason,
      autoReload: plan.autoReload,
    },
    browser,
    ...(effectiveEngineVersion ? { engineVersion: effectiveEngineVersion } : {}),
    v2,
  };
}

/**
 * 安装/更新 Yuna Browser Relay 扩展（Chromium 使用合并扩展：侧边栏 + 下载接管）。
 * 扩展文件从随包 resources 读取，清单与脚本用引擎版本盖章，写入原子覆盖。
 */
export async function installBrowserRelayExtension(
  engineVersion: string,
  engineBuild?: string,
): Promise<string> {
  if (!engineVersion) {
    throw new Error('IDE worker 未就绪，无法获取引擎版本');
  }
  const sourceDir = resolveBrowserRelayExtensionSourceDir();
  const targetDir = resolveBrowserRelayExtensionDir();
  if (!(await canReadSource(sourceDir))) {
    throw new Error(`扩展资源缺失: ${sourceDir}`);
  }
  await writeRelayExtensionFiles({
    sourceDir,
    targetDir,
    engineVersion,
    ...(engineBuild ? { engineBuild } : {}),
  });
  return targetDir;
}

/** 判断扩展资源目录是否可用 */
async function canReadSource(sourceDir: string): Promise<boolean> {
  for (const name of ['manifest.chrome.json', 'manifest.json']) {
    try {
      await readFile(path.join(sourceDir, name), 'utf8');
      return true;
    } catch {
      // info 继续尝试兼容清单文件
    }
  }
  return false;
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
