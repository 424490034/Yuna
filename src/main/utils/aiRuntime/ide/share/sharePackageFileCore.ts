/**
 * 分享包文件读写
 *
 * 口径：文件内容与密封文本完全一致，读回走统一校验。
 */

import { readFile, writeFile } from 'node:fs/promises';

import { createSharePackage, readSharePackage } from './sharePackageCore';
import type {
  CreateSharePackageOptions,
  CreateSharePackageResult,
  ShareOpenOptions,
  ShareOpenResult,
  ShareSnapshot,
} from './shareTypes';

/** 写入分享包选项 */
export interface WriteSharePackageFileInput {
  /** 目标文件路径 */
  filePath: string;
  /** 原始快照 */
  snapshot: ShareSnapshot;
  /** 创建选项 */
  options?: CreateSharePackageOptions;
}

/** 读取分享包选项 */
export interface ReadSharePackageFileInput {
  /** 源文件路径 */
  filePath: string;
  /** 读取选项 */
  options?: ShareOpenOptions;
}

/**
 * 写入分享包文件
 *
 * @param input 写入参数
 * @returns 创建结果
 */
export async function writeSharePackageFile(input: WriteSharePackageFileInput): Promise<CreateSharePackageResult> {
  const created = createSharePackage(input.snapshot, input.options);
  await writeFile(input.filePath, created.text, 'utf8');
  return created;
}

/**
 * 读取分享包文件
 *
 * @param input 读取参数
 * @returns 读取结果
 */
export async function readSharePackageFile(input: ReadSharePackageFileInput): Promise<ShareOpenResult> {
  const raw = await readFile(input.filePath, 'utf8');
  return readSharePackage(raw, input.options);
}
