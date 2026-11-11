// info Yuna Browser Relay 常用浏览器识别：Windows 默认 Chromium + 常见安装路径

import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import type { BrowserRelayBrowserInfo } from '../../../../../shared/ide/browserRelay';

const execFileAsync = promisify(execFile);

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
function browserKindFromProgId(progId: string): BrowserRelayBrowserInfo['kind'] {
  const lower = progId.toLowerCase();
  if (lower.includes('brave')) return 'brave';
  if (lower.includes('edge') || lower.includes('msedge')) return 'edge';
  if (lower.includes('chrome')) return 'chrome';
  return 'unsupported';
}

/** 常用浏览器展示信息 */
function browserInfo(kind: BrowserRelayBrowserInfo['kind']): BrowserRelayBrowserInfo {
  if (kind === 'chrome') {
    return { kind, label: 'Google Chrome', extensionsUrl: 'chrome://extensions/' };
  }
  if (kind === 'edge') {
    return { kind, label: 'Microsoft Edge', extensionsUrl: 'edge://extensions/' };
  }
  if (kind === 'brave') {
    return { kind, label: 'Brave', extensionsUrl: 'brave://extensions/' };
  }
  return { kind: 'unsupported', label: '未识别到 Chromium 浏览器' };
}

/** 常见安装路径候选 */
function browserExecutableCandidates(kind: BrowserRelayBrowserInfo['kind']): string[] {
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
  return [];
}

/** 识别系统默认 Chromium 浏览器 */
export async function detectDefaultBrowser(): Promise<BrowserRelayBrowserInfo> {
  const progId = await readDefaultBrowserProgId();
  const kind = browserKindFromProgId(progId);
  const info = browserInfo(kind);
  if (kind === 'unsupported') {
    return info;
  }
  for (const candidate of browserExecutableCandidates(kind)) {
    if (await pathExists(candidate)) {
      return { ...info, exePath: candidate };
    }
  }
  return info;
}
