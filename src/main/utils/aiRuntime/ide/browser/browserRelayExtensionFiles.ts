// info Yuna Browser Relay 扩展文件装配：读取安装版本、原子写入与品牌名读取
// info 版本以脚本戳为准、清单版本仅作回退；写入采用临时文件重命名，避免 Chrome 读到半截文件

import { access, cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  parseRelayExtensionScriptVersion,
  stampRelayExtensionScript,
} from '../../../ai/tools/ide/worker/browserRelayUpgrade';

/** 扩展固定文件名（与随包资源一致） */
export const RELAY_EXTENSION_FILES = [
  'background.js',
  'manifest.json',
  'options.html',
  'options.js',
  'LICENSE',
] as const;

/** 已安装扩展信息 */
export interface InstalledRelayExtensionInfo {
  /** 清单是否可读 */
  installed: boolean;
  /** 生效版本（脚本戳优先，缺省取清单） */
  version?: string;
  /** 脚本内版本戳 */
  scriptVersion?: string;
  /** 清单 version_name */
  manifestVersion?: string;
  /** 清单展示名 */
  name?: string;
}

/** 扩展写入参数 */
export interface RelayExtensionWriteInput {
  /** 随包资源目录 */
  sourceDir: string;
  /** 目标安装目录 */
  targetDir: string;
  /** 引擎版本 */
  engineVersion: string;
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

/** 原子写入单个文件：先写临时文件再重命名覆盖 */
async function writeFileAtomic(target: string, content: string): Promise<void> {
  const staged = `${target}.${randomUUID()}.tmp`;
  await writeFile(staged, content, 'utf8');
  try {
    await rename(staged, target);
  } catch (error) {
    await rm(staged, { force: true });
    throw error;
  }
}

/** 内容变化时才原子写入，避免无谓重写与文件占用 */
async function writeFileIfChanged(target: string, content: string): Promise<void> {
  const current = await readFile(target, 'utf8').catch(() => null);
  if (current === content) {
    return;
  }
  await writeFileAtomic(target, content);
}

/** 读取清单中的字符串字段 */
function readManifestString(manifest: unknown, key: string): string | undefined {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return undefined;
  }
  const value = (manifest as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** 读取已安装扩展信息（缺失或损坏按未安装处理） */
export async function readInstalledRelayExtensionInfo(
  dir: string,
): Promise<InstalledRelayExtensionInfo> {
  let manifest: unknown;
  try {
    manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'));
  } catch {
    return { installed: false };
  }

  let scriptVersion: string | undefined;
  try {
    scriptVersion = parseRelayExtensionScriptVersion(
      await readFile(path.join(dir, 'background.js'), 'utf8'),
    );
  } catch {
    // 脚本缺失时仅依赖清单版本
  }

  const manifestVersion = readManifestString(manifest, 'version_name');
  const name = readManifestString(manifest, 'name');
  const version = scriptVersion ?? manifestVersion;
  return {
    installed: true,
    ...(version ? { version } : {}),
    ...(scriptVersion ? { scriptVersion } : {}),
    ...(manifestVersion ? { manifestVersion } : {}),
    ...(name ? { name } : {}),
  };
}

/** 读取随包资源中的扩展展示名，用于识别品牌是否被改写 */
export async function readSourceRelayExtensionName(
  sourceDir: string,
): Promise<string | undefined> {
  if (!(await pathExists(path.join(sourceDir, 'manifest.json')))) {
    return undefined;
  }
  try {
    return readManifestString(
      JSON.parse(await readFile(path.join(sourceDir, 'manifest.json'), 'utf8')),
      'name',
    );
  } catch {
    return undefined;
  }
}

/** 写入扩展文件：清单与脚本盖章引擎版本，其余文件按资源覆盖 */
export async function writeRelayExtensionFiles(
  input: RelayExtensionWriteInput,
): Promise<void> {
  const { sourceDir, targetDir, engineVersion } = input;
  await mkdir(targetDir, { recursive: true });

  const manifestRaw = await readFile(path.join(sourceDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
  manifest.version_name = engineVersion;
  await writeFileIfChanged(
    path.join(targetDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, '\t')}\n`,
  );

  for (const name of RELAY_EXTENSION_FILES) {
    if (name === 'manifest.json' || name === 'background.js') {
      continue;
    }
    await writeFileIfChanged(
      path.join(targetDir, name),
      await readFile(path.join(sourceDir, name), 'utf8'),
    );
  }

  await cp(path.join(sourceDir, 'icons'), path.join(targetDir, 'icons'), {
    recursive: true,
  });

  // info 版本戳最后写入：中途失败时扩展仍上报旧版本，下次启动会重试升级
  const backgroundRaw = await readFile(path.join(sourceDir, 'background.js'), 'utf8');
  await writeFileIfChanged(
    path.join(targetDir, 'background.js'),
    stampRelayExtensionScript(backgroundRaw, engineVersion),
  );
}
