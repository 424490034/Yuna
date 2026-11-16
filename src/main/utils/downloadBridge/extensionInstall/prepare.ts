import { promises as fs } from 'node:fs';
import path from 'node:path';
import { resolveDownloadExtensionDirectory } from '../../aria2/downloadCliStatus';
import type {
  ExtensionInstallBrowser,
  PrepareExtensionManifestResult,
} from './types';

/** 浏览器与源清单文件名映射 */
const MANIFEST_SOURCES: Record<ExtensionInstallBrowser, string> = {
  chrome: 'manifest.chrome.json',
  edge: 'manifest.chrome.json',
  firefox: 'manifest.firefox.json',
};

/** 清单字段读取结果 */
interface ManifestIdentity {
  /** 插件名称 */
  name: string | null;
  /** 插件版本 */
  version: string | null;
}

/** 判断浏览器类型是否合法 */
export const isExtensionInstallBrowser = (
  value: unknown,
): value is ExtensionInstallBrowser =>
  value === 'chrome' || value === 'edge' || value === 'firefox';

/** 读取清单中的名称与版本 */
const readManifestIdentity = (raw: string, sourcePath: string): ManifestIdentity => {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`扩展清单格式非法：${sourcePath}`);
  }
  const record = parsed as Record<string, unknown>;
  if (
    record.manifest_version !== 2 &&
    record.manifest_version !== 3
  ) {
    throw new Error(`扩展清单缺少合法 manifest_version：${sourcePath}`);
  }
  const name = typeof record.name === 'string' ? record.name : null;
  const version = typeof record.version === 'string' ? record.version : null;
  return { name, version };
};

/**
 * 将分浏览器清单复制为浏览器可加载的标准 manifest.json
 * @param browser 目标浏览器
 * @param directory 扩展目录，默认按运行环境解析
 * @returns 准备结果
 */
export const prepareExtensionManifest = async (
  browser: ExtensionInstallBrowser,
  directory = resolveDownloadExtensionDirectory(),
): Promise<PrepareExtensionManifestResult> => {
  const sourcePath = path.join(directory, MANIFEST_SOURCES[browser]);
  const manifestPath = path.join(directory, 'manifest.json');
  try {
    const raw = await fs.readFile(sourcePath, 'utf8');
    const identity = readManifestIdentity(raw, sourcePath);
    await fs.writeFile(manifestPath, `${raw.trimEnd()}\n`, 'utf8');
    return {
      ok: true,
      browser,
      manifestPath,
      sourcePath,
      name: identity.name,
      version: identity.version,
    };
  } catch (error) {
    return {
      ok: false,
      browser,
      manifestPath: null,
      sourcePath: null,
      name: null,
      version: null,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
};

/**
 * 读取扩展目录中已准备的 manifest.json 是否存在
 * @param directory 扩展目录
 * @returns 是否存在
 */
export const hasPreparedExtensionManifest = async (
  directory = resolveDownloadExtensionDirectory(),
): Promise<boolean> => {
  try {
    await fs.access(path.join(directory, 'manifest.json'));
    return true;
  } catch {
    return false;
  }
};
