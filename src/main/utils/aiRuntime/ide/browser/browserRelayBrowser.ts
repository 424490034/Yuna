// info Yuna Browser Relay 常用浏览器识别：Windows 默认 Chromium + 常见安装路径
// info 支持按 browser.relayBrowser 偏好指定目标浏览器（含 Helium / Chromium），未安装时不回退其他浏览器

import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import type {
  BrowserRelayBrowserInfo,
  BrowserRelayBrowserKind,
} from '../../../../../shared/ide/browserRelay';
import type {
  RelayBrowserId,
  RelayBrowserPreference,
} from '../../../../../shared/ide/capabilitySettings';

const execFileAsync = promisify(execFile);

/** 可识别的浏览器规格（展示名 + 扩展管理页地址） */
const BROWSER_SPECS: Record<
  Exclude<BrowserRelayBrowserKind, 'unsupported'>,
  { label: string; extensionsUrl: string }
> = {
  chrome: { label: 'Google Chrome', extensionsUrl: 'chrome://extensions/' },
  chromium: { label: 'Chromium', extensionsUrl: 'chrome://extensions/' },
  edge: { label: 'Microsoft Edge', extensionsUrl: 'edge://extensions/' },
  brave: { label: 'Brave', extensionsUrl: 'brave://extensions/' },
  helium: { label: 'Helium', extensionsUrl: 'chrome://extensions/' },
};

/** 识别依赖（可注入替身便于单测；缺省走系统实现） */
export interface BrowserDetectDeps {
  /** 判断路径是否存在 */
  pathExists?: (target: string) => Promise<boolean>;
  /** 读取 Windows 默认浏览器 ProgId */
  readProgId?: () => Promise<string>;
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

/** 判断 Windows 注册表中的默认浏览器 ProgId */
async function readDefaultBrowserProgId(): Promise<string> {
  if (process.platform !== 'win32') {
    return '';
  }
  try {
    const { stdout } = await execFileAsync(
      'reg',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice',
        '/v',
        'ProgId',
      ],
      { encoding: 'utf8' },
    );
    const match = /ProgId\s+REG_\w+\s+(\S+)/i.exec(stdout);
    return match?.[1] ?? '';
  } catch {
    return '';
  }
}

/** 按 ProgId 映射常用浏览器 */
function browserKindFromProgId(progId: string): BrowserRelayBrowserKind {
  const lower = progId.toLowerCase();
  if (lower.includes('brave')) return 'brave';
  if (lower.includes('edge') || lower.includes('msedge')) return 'edge';
  if (lower.includes('chrome')) return 'chrome';
  return 'unsupported';
}

/** 常见安装路径候选 */
function browserExecutableCandidates(kind: RelayBrowserId): string[] {
  const programFiles = process.env.ProgramFiles ?? '';
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? '';
  const localAppData = process.env.LOCALAPPDATA ?? '';
  if (kind === 'chrome') {
    return [
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
  }
  if (kind === 'chromium') {
    return [
      path.join(programFiles, 'Chromium', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Chromium', 'Application', 'chrome.exe'),
      path.join(localAppData, 'Chromium', 'Application', 'chrome.exe'),
    ];
  }
  if (kind === 'edge') {
    return [
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ];
  }
  if (kind === 'brave') {
    return [
      path.join(programFiles, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
      path.join(programFilesX86, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
    ];
  }
  // info Helium 以 imput 打包、可执行文件名为 chrome.exe，优先用户级安装目录
  return [
    path.join(localAppData, 'imput', 'Helium', 'Application', 'chrome.exe'),
    path.join(programFiles, 'imput', 'Helium', 'Application', 'chrome.exe'),
    path.join(programFilesX86, 'imput', 'Helium', 'Application', 'chrome.exe'),
  ];
}

/** 在候选路径中挑选首个存在的可执行文件 */
async function firstExisting(
  kind: RelayBrowserId,
  exists: (target: string) => Promise<boolean>,
): Promise<string | undefined> {
  for (const candidate of browserExecutableCandidates(kind)) {
    if (await exists(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

/** 识别指定的单个浏览器：找到返回可用信息，缺失返回 unsupported + missingPreferred */
async function detectPreferred(
  preference: RelayBrowserId,
  exists: (target: string) => Promise<boolean>,
): Promise<BrowserRelayBrowserInfo> {
  const spec = BROWSER_SPECS[preference];
  const exePath = await firstExisting(preference, exists);
  if (exePath) {
    return { kind: preference, label: spec.label, exePath, extensionsUrl: spec.extensionsUrl };
  }
  return {
    kind: 'unsupported',
    label: spec.label,
    extensionsUrl: spec.extensionsUrl,
    missingPreferred: true,
    preferred: preference,
  };
}

/**
 * 识别系统默认 Chromium 浏览器。
 * preference 为 auto 时按默认浏览器识别；指定浏览器时只识别该浏览器，未安装返回 missingPreferred。
 */
export async function detectDefaultBrowser(
  preference: RelayBrowserPreference = 'auto',
  deps: BrowserDetectDeps = {},
): Promise<BrowserRelayBrowserInfo> {
  const exists = deps.pathExists ?? pathExists;
  if (preference !== 'auto') {
    return detectPreferred(preference, exists);
  }
  const progId = deps.readProgId ? await deps.readProgId() : await readDefaultBrowserProgId();
  const kind = browserKindFromProgId(progId);
  if (kind === 'unsupported') {
    return { kind: 'unsupported', label: '未识别到 Chromium 浏览器' };
  }
  const spec = BROWSER_SPECS[kind];
  const exePath = await firstExisting(kind, exists);
  if (exePath) {
    return { kind, label: spec.label, exePath, extensionsUrl: spec.extensionsUrl };
  }
  return { kind, label: spec.label, extensionsUrl: spec.extensionsUrl };
}
