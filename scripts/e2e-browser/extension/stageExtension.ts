// info 扩展暂存：source 模式裁剪源码，dist 模式直接加载打包产物，保证 Chromium 解包 ID 稳定
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ExtensionFlavor } from './types';

// info 扩展源码目录（仓库内置资源）
const SOURCE_DIR = path.resolve(process.cwd(), 'resources/download-extension');

// info 打包产物目录
const DIST_DIR = path.resolve(process.cwd(), 'dist-download-extension');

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

// info 各浏览器对应的打包目录
const DIST_FLAVOR: Record<ExtensionFlavor, string> = {
  chromium: 'chrome',
  firefox: 'firefox',
};

// info 源码模式复制的目录
const SOURCE_DIRS = ['icons', 'shared', 'src', 'vendor'];

// info 暂存结果
export interface StagedExtension {
  // info 扩展形态
  flavor: ExtensionFlavor;
  // info 暂存目录（可直接加载）
  directory: string;
  // info 生成的 manifest.json 路径
  manifestPath: string;
  // info 来源模式
  source: 'source' | 'dist';
}

/**
 * 复制目录并排除测试与临时文件
 * @param source 源目录
 * @param target 目标目录
 */
function copyDirectory(source: string, target: string): void {
  fs.cpSync(source, target, {
    recursive: true,
    filter: (item) => {
      const name = path.basename(item);
      return (
        !name.startsWith('.') &&
        !/\.(test|spec)\./.test(name) &&
        !name.endsWith('.log') &&
        !name.endsWith('.tmp')
      );
    },
  });
}

/**
 * 将扩展暂存到固定缓存目录
 * @param flavor 扩展形态
 * @param packaged 是否加载打包产物
 * @returns 暂存结果
 */
export function stageExtension(
  flavor: ExtensionFlavor,
  packaged = false,
): StagedExtension {
  const directory = path.join(CACHE_ROOT, flavor);
  // info 每次全量重建，避免旧文件残留影响解包 ID 与加载内容
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });

  if (packaged) {
    const distFlavorDir = path.join(DIST_DIR, DIST_FLAVOR[flavor]);
    if (!fs.existsSync(distFlavorDir)) {
      throw new Error(`扩展打包目录不存在：${distFlavorDir}`);
    }
    copyDirectory(distFlavorDir, directory);
    const manifestPath = path.join(directory, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      throw new Error(`打包产物缺少 manifest.json：${manifestPath}`);
    }
    return { flavor, directory, manifestPath, source: 'dist' };
  }

  if (!fs.existsSync(SOURCE_DIR)) {
    throw new Error(`扩展源码目录不存在：${SOURCE_DIR}`);
  }
  for (const name of SOURCE_DIRS) {
    const source = path.join(SOURCE_DIR, name);
    if (!fs.existsSync(source)) {
      throw new Error(`扩展资源目录缺失：${source}`);
    }
    copyDirectory(source, path.join(directory, name));
  }
  const sourceManifest = path.join(SOURCE_DIR, MANIFEST_FILE[flavor]);
  if (!fs.existsSync(sourceManifest)) {
    throw new Error(`扩展清单不存在：${sourceManifest}`);
  }
  const manifestPath = path.join(directory, 'manifest.json');
  fs.copyFileSync(sourceManifest, manifestPath);
  return { flavor, directory, manifestPath, source: 'source' };
}
