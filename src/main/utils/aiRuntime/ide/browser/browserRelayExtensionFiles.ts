// info Yuna Browser Relay 扩展文件装配：读取已安装版本、原子写入与品牌名读取
// info 版本以脚本戳为准、清单版本兜底；写入先完整暂存扩展目录，再替换安装目录

import { access, cp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import {
  parseRelayExtensionScriptStamp,
  stampRelayExtensionScript,
} from '../../../ai/tools/ide/worker/browserRelayUpgrade';

/** 扩展源清单候选（兼容新旧资源目录） */
const SOURCE_MANIFEST_CANDIDATES = ['manifest.chrome.json', 'manifest.json'] as const;

/** 扩展源脚本候选（相对源目录；合并扩展入口在根，弹出式在 src） */
const SOURCE_BACKGROUND_CANDIDATES = ['background.js', 'src/background.js'] as const;

/** 已安装扩展信息 */
export interface InstalledRelayExtensionInfo {
  /** 清单是否可读 */
  installed: boolean;
  /** 有效版本：脚本优先，缺省取清单 */
  version?: string;
  /** 脚本内版本号 */
  scriptVersion?: string;
  /** 清单 version_name */
  manifestVersion?: string;
  /** 脚本内构建标识（旧脚本缺失） */
  build?: string;
  /** 清单展示名 */
  name?: string;
}

/** 扩展写入参数 */
export interface RelayExtensionWriteInput {
  /** 扩展源目录 */
  sourceDir: string;
  /** 目标安装目录 */
  targetDir: string;
  /** 引擎版本 */
  engineVersion: string;
  /** 应用构建标识（与版本共同驱动重写） */
  engineBuild?: string;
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

/** 原子写入单个文件：先写临时文件，再重命名覆盖 */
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

/** 内容变化时原子写入，避免无意义改写临时文件 */
async function writeFileIfChanged(target: string, content: string): Promise<void> {
  const current = await readFile(target, 'utf8').catch(() => null);
  if (current === content) {
    return;
  }
  await writeFileAtomic(target, content);
}

/** 从候选相对路径中挑选第一个存在项 */
async function pickExistingRelative(
  dir: string,
  candidates: readonly string[],
): Promise<string | undefined> {
  for (const relative of candidates) {
    if (await pathExists(path.join(dir, relative))) {
      return relative;
    }
  }
  return undefined;
}

/** 读取清单中的字符串字段 */
function readManifestString(manifest: unknown, key: string): string | undefined {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return undefined;
  }
  const value = (manifest as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** 判断已安装清单是否为合并扩展（含 side_panel） */
export async function readInstalledManifestHasSidePanel(dir: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    const sidePanel = manifest.side_panel;
    return Boolean(sidePanel && typeof sidePanel === 'object' && !Array.isArray(sidePanel));
  } catch {
    return false;
  }
}

/** 读取已安装扩展信息；缺失或损坏按未安装处理 */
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
  let scriptBuild: string | undefined;
  const backgroundRelative = await pickExistingRelative(dir, SOURCE_BACKGROUND_CANDIDATES);
  if (backgroundRelative) {
    try {
      const stamp = parseRelayExtensionScriptStamp(
        await readFile(path.join(dir, backgroundRelative), 'utf8'),
      );
      scriptVersion = stamp?.version;
      scriptBuild = stamp?.build;
    } catch {
      // 脚本缺失时仅保留清单版本
    }
  }

  const manifestVersion = readManifestString(manifest, 'version_name');
  const name = readManifestString(manifest, 'name');
  const version = scriptVersion ?? manifestVersion;
  return {
    installed: true,
    ...(version ? { version } : {}),
    ...(scriptVersion ? { scriptVersion } : {}),
    ...(manifestVersion ? { manifestVersion } : {}),
    ...(scriptBuild ? { build: scriptBuild } : {}),
    ...(name ? { name } : {}),
  };
}

/** Firefox 源清单（下载中心可为 Firefox 准备专用 manifest.json） */
const FIREFOX_MANIFEST_FILE = 'manifest.firefox.json';

/** 判断已安装清单是否由 Firefox 变体准备（含 gecko 段） */
async function isPreparedFirefoxManifest(dir: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(path.join(dir, 'manifest.json'), 'utf8'),
    ) as Record<string, unknown>;
    const specific = manifest.browser_specific_settings;
    return Boolean(
      specific &&
        typeof specific === 'object' &&
        !Array.isArray(specific) &&
        (specific as Record<string, unknown>).gecko,
    );
  } catch {
    return false;
  }
}

/** 读取扩展源中的展示名，用于识别品牌是否被改写 */
export async function readSourceRelayExtensionName(
  sourceDir: string,
): Promise<string | undefined> {
  const manifestRelative = await pickExistingRelative(sourceDir, SOURCE_MANIFEST_CANDIDATES);
  if (!manifestRelative) {
    return undefined;
  }
  try {
    return readManifestString(
      JSON.parse(await readFile(path.join(sourceDir, manifestRelative), 'utf8')),
      'name',
    );
  } catch {
    return undefined;
  }
}

/** 扩展写入队列：同一进程内并发写入扩展目录会互相 rm/cp 导致 EEXIST 或文件缺失，必须串行 */
let extensionWriteQueue: Promise<void> = Promise.resolve();

/** 串行执行扩展目录写入操作 */
async function withExtensionWriteLock<T>(task: () => Promise<T>): Promise<T> {
  const previous = extensionWriteQueue;
  let release!: () => void;
  extensionWriteQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await task();
  } finally {
    release();
  }
}

/** 写入扩展文件：完整暂存后替换目标目录，并写入版本清单与脚本戳 */
export async function writeRelayExtensionFiles(
  input: RelayExtensionWriteInput,
): Promise<void> {
  const { sourceDir, targetDir, engineVersion, engineBuild } = input;
  await withExtensionWriteLock(async () => {
    const manifestRelative = await pickExistingRelative(sourceDir, SOURCE_MANIFEST_CANDIDATES);
    if (!manifestRelative) {
      throw new Error(`扩展资源缺失清单: ${sourceDir}`);
    }
    // info 下载中心可能已把目标清单准备为 Firefox 变体，重写时沿用，避免升级后 Firefox 无法加载
    const preferFirefox =
      (await isPreparedFirefoxManifest(targetDir)) &&
      (await pathExists(path.join(sourceDir, FIREFOX_MANIFEST_FILE)));
    const selectedManifest = preferFirefox ? FIREFOX_MANIFEST_FILE : manifestRelative;

    // info 完整复制源目录到暂存目录，保证 popup/shared/vendor/icons 等运行文件不缺失
    const stagingDir = `${targetDir}.staging-${randomUUID()}`;
    await rm(stagingDir, { recursive: true, force: true });
    try {
      await cp(sourceDir, stagingDir, { recursive: true });

      const manifestRaw = await readFile(path.join(sourceDir, selectedManifest), 'utf8');
      const manifest = JSON.parse(manifestRaw) as Record<string, unknown>;
      manifest.version_name = engineVersion;
      await writeFileIfChanged(
        path.join(stagingDir, 'manifest.json'),
        `${JSON.stringify(manifest, null, '\t')}\n`,
      );

      const backgroundRelative = await pickExistingRelative(
        sourceDir,
        SOURCE_BACKGROUND_CANDIDATES,
      );
      if (backgroundRelative) {
        const backgroundRaw = await readFile(
          path.join(sourceDir, backgroundRelative),
          'utf8',
        );
        await writeFileIfChanged(
          path.join(stagingDir, backgroundRelative),
          stampRelayExtensionScript(backgroundRaw, engineVersion, engineBuild),
        );
      }

      // info 先完整准备好暂存目录，再替换目标目录，避免中途失败留下半套扩展文件
      await rm(targetDir, { recursive: true, force: true });
      await rename(stagingDir, targetDir);
    } finally {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    }
  });
}
