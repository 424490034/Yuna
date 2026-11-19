/**
 * Tiny 管理器测试夹具：写入合法、损坏与超限的模型版本目录及残留临时目录。
 */

import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_TINY_MODEL_MAX_BYTES, TINY_MODEL_MANIFEST_FILE } from '../../tinyModelCacheTypes';

/** 夹具文件 */
export interface ManagerFixtureFile {
  /** 相对文件名 */
  name: string;
  /** 文本内容 */
  content: string;
}

/** 默认夹具文件 */
const DEFAULT_FILES: ManagerFixtureFile[] = [
  { name: 'model.onnx', content: 'abc' },
  { name: 'tokenizer.json', content: 'de' },
];

/**
 * 写入一个合法模型版本目录。
 * @param options 写入选项
 * @returns 版本目录绝对路径
 */
export function writeManagerVersion(options: {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
  /** 夹具文件 */
  files?: ManagerFixtureFile[];
}): string {
  /** 夹具文件 */
  const files = options.files ?? DEFAULT_FILES;
  /** 版本目录 */
  const versionDir = path.join(options.cacheRoot, options.modelKey, options.version);
  fs.mkdirSync(versionDir, { recursive: true });
  /** 清单文件条目 */
  const entries = files.map((file) => {
    /** 目标文件路径 */
    const target = path.join(versionDir, file.name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content, 'utf8');
    return { name: file.name, bytes: Buffer.byteLength(file.content) };
  });
  /** 总字节数 */
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  fs.writeFileSync(
    path.join(versionDir, TINY_MODEL_MANIFEST_FILE),
    JSON.stringify({
      schemaVersion: 1,
      key: options.modelKey,
      version: options.version,
      files: entries,
      totalBytes,
    }),
    'utf8',
  );
  return versionDir;
}

/**
 * 写入一个清单损坏的模型版本目录。
 * @param options 写入选项
 * @returns 版本目录绝对路径
 */
export function writeCorruptManagerVersion(options: {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
}): string {
  /** 版本目录 */
  const versionDir = path.join(options.cacheRoot, options.modelKey, options.version);
  fs.mkdirSync(versionDir, { recursive: true });
  fs.writeFileSync(path.join(versionDir, TINY_MODEL_MANIFEST_FILE), '{bad-json', 'utf8');
  return versionDir;
}

/**
 * 写入一个声明总量超过默认上限的模型版本目录。
 * @param options 写入选项
 * @returns 版本目录绝对路径
 */
export function writeOversizeManagerVersion(options: {
  /** 缓存根 */
  cacheRoot: string;
  /** 模型键 */
  modelKey: string;
  /** 模型版本 */
  version: string;
}): string {
  /** 版本目录 */
  const versionDir = path.join(options.cacheRoot, options.modelKey, options.version);
  fs.mkdirSync(versionDir, { recursive: true });
  fs.writeFileSync(path.join(versionDir, 'model.onnx'), 'x', 'utf8');
  /** 超限总字节数 */
  const totalBytes = DEFAULT_TINY_MODEL_MAX_BYTES + 1;
  fs.writeFileSync(
    path.join(versionDir, TINY_MODEL_MANIFEST_FILE),
    JSON.stringify({
      schemaVersion: 1,
      key: options.modelKey,
      version: options.version,
      files: [{ name: 'model.onnx', bytes: totalBytes }],
      totalBytes,
    }),
    'utf8',
  );
  return versionDir;
}

/**
 * 写入一个残留临时目录。
 * @param options 写入选项
 * @returns 临时目录绝对路径
 */
export function writeStaleManagerDir(options: {
  /** 模型目录 */
  modelDir: string;
  /** 目录名 */
  name: string;
  /** 文本内容 */
  content?: string;
}): string {
  /** 临时目录 */
  const target = path.join(options.modelDir, options.name);
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, 'partial.bin'), options.content ?? 'partial', 'utf8');
  return target;
}
