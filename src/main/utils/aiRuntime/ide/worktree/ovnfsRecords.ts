/**
 * OVNFS 检出记录
 *
 * 职责：把检出身份与来源写入保留目录，供会话恢复与工作树维护读取；
 * 写入使用临时文件加原子重命名，避免暴露半写记录。
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { OvnfsCheckout } from './backend';

/** 管理目录内保留的记录子目录 */
export const OVNFS_RECORD_DIR = '.ovnfs';

/** 检出记录，来源关系在检出不存后仍保留 */
export interface OvnfsRecord extends OvnfsCheckout {
  /** 检出根 */
  root: string;
  /** 派生来源 */
  source: string;
  /** 是否已移除 */
  removed?: boolean;
}

/** 记录读写选项 */
export interface OvnfsRecordStoreOptions {
  /** 记录目录 */
  recordsDir: string;
}

/** 判断未知值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 记录文件路径
 *
 * 以检出身份摘要为文件名，同一检出重复写入覆盖同一条记录。
 *
 * @param recordsDir 记录目录
 * @param record 检出记录
 * @returns 记录文件绝对路径
 */
function recordPath(recordsDir: string, record: OvnfsCheckout): string {
  const key = createHash('sha1')
    .update(JSON.stringify([record.command, record.checkout, record.created]))
    .digest('hex');
  return path.join(recordsDir, `${key}.json`);
}

/**
 * 原子写入检出记录
 *
 * @param record 检出记录
 * @param options 记录目录
 */
export async function writeOvnfsRecord(
  record: OvnfsRecord,
  options: OvnfsRecordStoreOptions,
): Promise<void> {
  await fs.mkdir(options.recordsDir, { recursive: true });
  const target = recordPath(options.recordsDir, record);
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(record), 'utf8');
    await fs.rename(temp, target);
  } finally {
    await fs.rm(temp, { force: true }).catch(() => undefined);
  }
}

/**
 * 读取全部检出记录
 *
 * 记录文件非法时抛出，避免用错误来源损坏后续清理。
 *
 * @param options 记录目录
 * @returns 检出记录列表
 */
export async function readOvnfsRecords(options: OvnfsRecordStoreOptions): Promise<OvnfsRecord[]> {
  let names: string[];
  try {
    names = await fs.readdir(options.recordsDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const records: OvnfsRecord[] = [];
  for (const name of names.filter((item) => item.endsWith('.json'))) {
    const raw = await fs.readFile(path.join(options.recordsDir, name), 'utf8');
    records.push(parseRecord(raw, name));
  }
  return records;
}

/**
 * 解析并校验单条记录
 *
 * @param raw 原始 JSON 文本
 * @param name 文件名
 * @returns 检出记录
 */
function parseRecord(raw: string, name: string): OvnfsRecord {
  // 未收敛的解析结果
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`OVNFS 检出记录不是合法 JSON：${name}`);
  }
  if (
    !isRecord(value) ||
    typeof value.command !== 'string' ||
    typeof value.checkout !== 'string' ||
    typeof value.created !== 'string' ||
    typeof value.root !== 'string' ||
    typeof value.source !== 'string' ||
    !path.isAbsolute(value.root) ||
    !path.isAbsolute(value.source) ||
    (value.base !== undefined && typeof value.base !== 'string')
  ) {
    throw new Error(`OVNFS 检出记录字段非法：${name}`);
  }
  return {
    command: value.command,
    checkout: value.checkout,
    created: value.created,
    root: value.root,
    source: value.source,
    ...(value.base === undefined ? {} : { base: value.base }),
    removed: value.removed === true,
  };
}
