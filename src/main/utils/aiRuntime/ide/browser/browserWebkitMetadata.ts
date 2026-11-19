// info WebKit/ABKit 安装元数据：解析安装目录、主机文件名与版本记录
// info 只做本地文件系统检查，不下载、不联网

import { type Stats } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** ABKit 引擎目录相对用户主目录的片段 */
const ABKIT_INSTALL_SEGMENTS = ['.o2', 'lib', 'abkit'] as const;

/** 引擎版本记录文件名 */
export const ABKIT_VERSION_FILE = 'VERSION';

/** ABKit 安装目录检查结果 */
export interface AbkitInstallInspection {
  installDir: string;
  hostName: string;
  hostPath: string;
  hostExists: boolean;
  versionFile: string;
  recordedVersion?: string;
  missing: boolean;
  stale: boolean;
}

/** 解析 ABKit 安装目录 */
export function resolveAbkitInstallDir(input?: { homeDir?: string }): string {
  return join(input?.homeDir ?? homedir(), ...ABKIT_INSTALL_SEGMENTS);
}

/** 解析平台对应的主机文件名 */
export function resolveAbkitHostName(
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === 'win32' ? 'ABHost.exe' : 'ABHost';
}

/** 解析默认主机完整路径 */
export function resolveAbkitHostPath(input?: {
  homeDir?: string;
  platform?: NodeJS.Platform;
}): string {
  return join(resolveAbkitInstallDir(input), resolveAbkitHostName(input?.platform));
}

/** 读取文件状态，缺失或不可访问时返回 null */
export async function statPathOrNull(filePath: string): Promise<Stats | null> {
  try {
    return await stat(filePath);
  } catch {
    return null;
  }
}

/** 读取引擎目录的版本记录 */
export async function readVersionRecord(
  installDir: string,
): Promise<{ versionFile: string; recordedVersion?: string }> {
  const versionFile = join(installDir, ABKIT_VERSION_FILE);
  try {
    const raw = (await readFile(versionFile, 'utf8')).trim();
    return raw ? { versionFile, recordedVersion: raw } : { versionFile };
  } catch {
    return { versionFile };
  }
}

/** 检查默认 ABKit 安装目录的主机与版本记录 */
export async function inspectAbkitInstall(input?: {
  homeDir?: string;
  platform?: NodeJS.Platform;
}): Promise<AbkitInstallInspection> {
  const platform = input?.platform ?? process.platform;
  const installDir = resolveAbkitInstallDir({ homeDir: input?.homeDir });
  const hostName = resolveAbkitHostName(platform);
  const hostPath = join(installDir, hostName);
  const hostStat = await statPathOrNull(hostPath);
  const hostExists = hostStat?.isFile() === true;
  const record = await readVersionRecord(installDir);
  return {
    installDir,
    hostName,
    hostPath,
    hostExists,
    ...record,
    missing: !hostExists,
    stale: hostExists && record.recordedVersion === undefined,
  };
}
