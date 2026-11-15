// info 扩展暂存：复制扩展源码到固定缓存目录并生成 manifest.json，保证 Chromium 解包 ID 稳定
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ExtensionFlavor } from './types';

// info 扩展源码目录（仓库内置资源）
const SOURCE_DIR = path.resolve(process.cwd(), 'resources/download-extension');

// info 固定暂存根目录（路径固定才能保证 Chromium 解包 ID 稳定）
const CACHE_ROOT = path.resolve(
  process.cwd(),
  'node_modules/.cache/yuna-e2e/ext',
);

// info 各浏览器对应的清单文件
const MANIFEST_FILE: Record<ExtensionFlavor, string> = {
  chromium: 'manifest.chrome.json',
  firefox: 'manifest.firefox.json',
};

// info 暂存结果
export interface StagedExtension {
  // info 扩展形态
  flavor: ExtensionFlavor;
  // info 暂存目录（可直接加载）
  directory: string;
  // info 生成的 manifest.json 路径
  manifestPath: string;
}

/**
 * 将扩展源码复制到固定缓存目录
 * @param flavor 扩展形态
 * @returns 暂存结果
 */
export function stageExtension(flavor: ExtensionFlavor): StagedExtension {
  if (!fs.existsSync(SOURCE_DIR)) {
    throw new Error(`扩展源码目录不存在：${SOURCE_DIR}`);
  }
  const directory = path.join(CACHE_ROOT, flavor);
  // info 每次全量重建，避免旧文件残留影响解包 ID 与加载内容
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  fs.cpSync(SOURCE_DIR, directory, { recursive: true });
  const sourceManifest = path.join(directory, MANIFEST_FILE[flavor]);
  if (!fs.existsSync(sourceManifest)) {
    throw new Error(`扩展清单不存在：${sourceManifest}`);
  }
  const manifestPath = path.join(directory, 'manifest.json');
  fs.copyFileSync(sourceManifest, manifestPath);
  return { flavor, directory, manifestPath };
}
