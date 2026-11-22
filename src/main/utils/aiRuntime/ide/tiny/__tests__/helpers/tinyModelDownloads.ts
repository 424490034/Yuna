/**
 * Tiny 下载测试辅助：构造真实摘要清单、写入既有版本目录与列出残留目录。
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  TINY_MODEL_MANIFEST_FILE,
  type TinyModelFileEntry,
  type TinyModelManifest,
} from '../../tinyModelCacheTypes';

/** 测试夹具文件 */
export interface FixtureFile {
  /** 相对文件名 */
  name: string;
  /** 文本内容 */
  content: string;
}

/**
 * 计算内容 SHA-256。
 * @param content 文件内容
 * @returns 十六进制摘要
 */
export function sha256Of(content: string | Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * 根据夹具文件构造合法清单。
 * @param modelKey 模型键
 * @param version 模型版本
 * @param files 夹具文件
 * @returns 清单对象
 */
export function buildManifest(modelKey: string, version: string, files: FixtureFile[]): TinyModelManifest {
  /** 清单文件条目 */
  const entries: TinyModelFileEntry[] = files.map((file) => ({
    name: file.name,
    bytes: Buffer.byteLength(file.content),
    sha256: sha256Of(file.content),
  }));
  /** 文件总字节数 */
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  return { schemaVersion: 1, key: modelKey, version, files: entries, totalBytes };
}

/**
 * 写入一个既有版本目录（用于验证失败时旧版本不被破坏）。
 * @param cacheRoot 缓存根
 * @param manifest 版本清单
 * @param files 夹具文件
 * @returns 版本目录绝对路径
 */
export function writeExistingVersion(cacheRoot: string, manifest: TinyModelManifest, files: FixtureFile[]): string {
  /** 版本目录 */
  const versionDir = path.join(cacheRoot, manifest.key, manifest.version);
  fs.mkdirSync(versionDir, { recursive: true });
  for (const file of files) {
    /** 目标文件路径 */
    const target = path.join(versionDir, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content, 'utf8');
  }
  fs.writeFileSync(path.join(versionDir, TINY_MODEL_MANIFEST_FILE), JSON.stringify(manifest), 'utf8');
  return versionDir;
}

/**
 * 列出缓存根下全部临时目录名。
 * @param cacheRoot 缓存根
 * @returns 临时目录名列表
 */
export function listStagingDirs(cacheRoot: string): string[] {
  if (!fs.existsSync(cacheRoot)) {
    return [];
  }
  /** 缓存根下的所有目录名 */
  const names = fs.readdirSync(cacheRoot, { withFileTypes: true });
  return names
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => {
      /** 模型键目录 */
      const modelDir = path.join(cacheRoot, entry.name);
      return fs
        .readdirSync(modelDir, { withFileTypes: true })
        .filter((child) => child.isDirectory())
        .map((child) => child.name);
    })
    .filter((name) => name.startsWith('.staging-') || name.includes('.bak-'));
}
