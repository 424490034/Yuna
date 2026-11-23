/**
 * 任务隔离检出记录
 *
 * 职责：在隔离目录记录其代表的 OVNFS 检出，供工作树清扫在任务崩溃后
 * 重试移除；记录在移除确认前保留。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { removeCheckout, type OvnfsClient } from './checkouts';
import { resolveOvnfsClient } from './checkoutTransport';

/** 隔离目录内的检出记录文件名 */
export const OVNFS_CHECKOUT_FILE = '.yuna-ovnfs-checkout.json';

/** 隔离目录记录的检出内容 */
export interface CheckoutRecord {
  /** 打开检出的命令或进程内回退标识 */
  command: string;
  /** 检出名 */
  checkout: string;
  /** 同捕获上的起始检出，存在时需要一并移除 */
  start?: string;
  /** 进程内回退检出根 */
  base?: string;
}

/** 释放选项 */
export interface ReleaseOvnfsCheckoutOptions {
  /** 直接注入的检出客户端 */
  client?: OvnfsClient;
  /** 按记录解析客户端 */
  resolveClient?: (record: CheckoutRecord, dir: string) => OvnfsClient;
}

/**
 * 移除隔离目录记录的检出
 *
 * @param dir 隔离目录
 * @param options 释放选项
 * @returns 是否记录过检出；无记录返回 false
 */
export async function releaseOvnfsCheckout(
  dir: string,
  options: ReleaseOvnfsCheckoutOptions = {},
): Promise<boolean> {
  const raw = await fs
    .readFile(path.join(dir, OVNFS_CHECKOUT_FILE), 'utf8')
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
  if (raw === undefined) return false;
  const record = parseCheckoutRecord(raw, dir);
  const client =
    options.client ??
    options.resolveClient?.(record, dir) ??
    resolveOvnfsClient({
      inProcess: { baseDir: record.base ?? path.join(dir, '.yuna-ovnfs') },
    });
  if (record.start) await removeCheckout(client, record.start);
  await removeCheckout(client, record.checkout);
  return true;
}

/**
 * 解析并校验检出记录
 *
 * @param raw 原始 JSON 文本
 * @param dir 隔离目录，用于错误信息
 * @returns 检出记录
 */
function parseCheckoutRecord(raw: string, dir: string): CheckoutRecord {
  // 未收敛的解析结果
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error(`OVNFS 隔离记录不是合法 JSON：${dir}`);
  }
  if (typeof value !== 'object' || value === null) {
    throw new Error(`OVNFS 隔离记录字段非法：${dir}`);
  }
  const record = value as Partial<CheckoutRecord>;
  if (
    typeof record.command !== 'string' ||
    typeof record.checkout !== 'string' ||
    (record.start !== undefined && typeof record.start !== 'string') ||
    (record.base !== undefined && typeof record.base !== 'string')
  ) {
    throw new Error(`OVNFS 隔离记录字段非法：${dir}`);
  }
  return {
    command: record.command,
    checkout: record.checkout,
    ...(record.start === undefined ? {} : { start: record.start }),
    ...(record.base === undefined ? {} : { base: record.base }),
  };
}
