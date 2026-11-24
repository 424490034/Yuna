// info IDE 引擎版本解析：优先读取随包产物清单，worker 未启动时也能安装/升级扩展

import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { resolveIdeToolWorkerEntry } from './workerPaths';

/** 随 worker 产出的引擎版本清单文件名 */
const ENGINE_VERSION_FILE = 'engine-version.json';

/** 引擎版本清单结构 */
interface EngineVersionManifest {
  /** 引擎版本号 */
  version?: unknown;
}

/** 从任意值解析版本号（非字符串或空串返回空串） */
function parseVersion(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读取 JSON 文件中的 version 字段（缺失或解析失败返回空串） */
async function readVersionFile(filePath: string): Promise<string> {
  try {
    const text = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(text) as EngineVersionManifest;
    return parseVersion(parsed.version);
  } catch {
    return '';
  }
}

/** 读取开发态 poc 依赖清单中的引擎版本（旧产物没有版本清单时兜底） */
async function readDevManifestVersion(): Promise<string> {
  const manifestPath = join(process.cwd(), 'build', 'ide-tool-poc', 'package.json');
  try {
    const text = await readFile(manifestPath, 'utf8');
    const parsed = JSON.parse(text) as { dependencies?: Record<string, unknown> };
    return parseVersion(parsed.dependencies?.['@oh-my-pi/pi-coding-agent']);
  } catch {
    return '';
  }
}

/**
 * 读取随包引擎版本。
 * 生产读 resources/ide/engine-version.json；开发读 build/ide/dist 同目录清单。
 * 显式传入 workerEntry 时不回退开发清单，避免测试或诊断拿到仓库版本。
 * @param workerEntry worker 入口路径（缺省按当前环境解析）
 * @returns 引擎版本号，无法读取时为空串
 */
export async function readBundledEngineVersion(workerEntry?: string): Promise<string> {
  const explicitEntry = workerEntry !== undefined;
  let entry = workerEntry;
  if (!entry) {
    try {
      entry = resolveIdeToolWorkerEntry();
    } catch {
      entry = undefined;
    }
  }
  if (entry) {
    const version = await readVersionFile(join(dirname(entry), ENGINE_VERSION_FILE));
    if (version) {
      return version;
    }
    if (explicitEntry) {
      return '';
    }
  }
  return readDevManifestVersion();
}
