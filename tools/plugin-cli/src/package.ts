import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  MAX_ARCHIVE_BYTES,
} from '../../../src/main/utils/downloadPlugins/external/security';
import { extractZip } from '../../../src/main/utils/downloadPlugins/external/zipExtractor';
import {
  FIXED_ZIP_DATE,
  computeDigest,
  listPackageFiles,
  readManifest,
} from './files';

/** 打包选项 */
export interface PackageOptions {
  /** 插件目录 */
  directory: string;
  /** 输出路径 */
  output?: string;
  /** 是否使用 .zip 扩展名 */
  zip?: boolean;
}

/** 打包结果 */
export interface PackageResult {
  /** 输出路径 */
  outputPath: string;
  /** 包摘要 */
  digest: string;
  /** 文件数 */
  files: number;
  /** 归档字节数 */
  archiveBytes: number;
}

/**
 * 打包插件目录
 * @param options 打包选项
 * @returns 打包结果
 */
export const packagePlugin = async (
  options: PackageOptions,
): Promise<PackageResult> => {
  const root = path.resolve(options.directory);
  const manifest = readManifest(root) as { id?: unknown; version?: unknown };
  if (typeof manifest.id !== 'string' || typeof manifest.version !== 'string') {
    throw new Error('plugin.json 缺少 id 或 version');
  }
  const files = listPackageFiles(root);
  const sourceDigest = computeDigest(files);
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.relative, readFileSync(file.absolute), {
      date: FIXED_ZIP_DATE,
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
      unixPermissions: 0o644,
    });
  }
  const outputPath = path.resolve(
    options.output ??
      path.join(
        root,
        `${manifest.id}-${manifest.version}${options.zip ? '.zip' : '.yunaext'}`,
      ),
  );
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
    platform: 'UNIX',
    streamFiles: false,
  });
  if (buffer.length > MAX_ARCHIVE_BYTES) {
    throw new Error('插件归档超过大小限制');
  }
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, buffer, { mode: 0o644 });

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-package-'));
  try {
    await extractZip(outputPath, temp);
    const extracted = listPackageFiles(temp);
    const extractedDigest = computeDigest(extracted);
    if (extractedDigest !== sourceDigest) {
      throw new Error('打包回读摘要与源目录不一致');
    }
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
  return {
    outputPath,
    digest: sourceDigest,
    files: files.length,
    archiveBytes: statSync(outputPath).size,
  };
};

/**
 * 计算文件摘要
 * @param filePath 文件路径
 * @returns SHA-256
 */
export const sha256File = (filePath: string): string =>
  createHash('sha256').update(readFileSync(filePath)).digest('hex');
