/**
 * localSpillCore — local:// 溢出文件命名与编号分配纯核心。
 *
 * 溢出编号 N 对应会话 local:// 根下 `<N>.log`，回读地址 `local://<N>.log`。
 * 编号分配扫描既有 `<N>.log` 求最大编号 + 1，并以排他创建（wx）认领：
 * 并发分配不会重复发号，模型先写的同名文件也不会被覆盖。
 */
import { closeSync, mkdirSync, openSync, readdirSync } from 'node:fs';
import * as path from 'node:path';

/** 溢出 URL 前缀 */
export const LOCAL_SPILL_URL_PREFIX = 'local://';

/** 溢出文件后缀 */
export const LOCAL_SPILL_SUFFIX = '.log';

/** 尾部 `local://N.log`（可带行选择器：`local://7.log:raw:1-30`） */
const LEADING_SPILL_RE = /^local:\/\/(\d+)\.log(?=$|:)/i;

/** 自由文本中所有 `local://N.log`（编号不得并入更长文件名） */
const EMBEDDED_SPILL_RE = /local:\/\/(\d+)\.log(?![\w.-])/gi;

/** 根内溢出文件名形状 `<N>.log` */
const SPILL_FILE_NAME_RE = /^(\d+)\.log$/;

/** 编号文本转安全整数（越界返回 undefined） */
function safeId(text: string): number | undefined {
  const id = Number(text);
  return Number.isSafeInteger(id) ? id : undefined;
}

/**
 * 溢出编号对应的 local:// 地址。
 * @param id 溢出编号
 * @returns `local://<id>.log`
 */
export function spillUrl(id: number | string): string {
  return `${LOCAL_SPILL_URL_PREFIX}${id}${LOCAL_SPILL_SUFFIX}`;
}

/**
 * 文本是溢出地址时返回其编号（允许尾随行选择器），否则 undefined。
 * @param text 待识别文本
 * @returns 溢出编号；非溢出地址 undefined
 */
export function parseSpillUrl(text: string): number | undefined {
  const matched = LEADING_SPILL_RE.exec(text.trim());
  return matched ? safeId(matched[1] as string) : undefined;
}

/**
 * 自由文本中出现的全部溢出编号（去重升序）。
 * @param text 待扫描文本
 * @returns 溢出编号列表；无命中为空数组
 */
export function spillUrlIds(text: string): number[] {
  if (!text.includes(LOCAL_SPILL_URL_PREFIX)) {
    return [];
  }
  const ids = new Set<number>();
  for (const matched of text.matchAll(EMBEDDED_SPILL_RE)) {
    const id = safeId(matched[1] as string);
    if (id !== undefined) {
      ids.add(id);
    }
  }
  return [...ids].sort((left, right) => left - right);
}

/**
 * 溢出编号对应的根内文件名。
 * @param id 溢出编号
 * @returns `<id>.log`
 */
export function spillFileName(id: number | string): string {
  return `${id}${LOCAL_SPILL_SUFFIX}`;
}

/**
 * 根内文件名是溢出文件时返回其编号，否则 undefined。
 * @param name 文件名
 * @returns 溢出编号；非溢出文件 undefined
 */
export function spillIdOfFileName(name: string): number | undefined {
  const matched = SPILL_FILE_NAME_RE.exec(name);
  if (!matched) return undefined;
  const id = Number(matched[1]);
  return Number.isSafeInteger(id) ? id : undefined;
}

/**
 * 扫描根目录当前最大溢出编号（目录缺失/不可读取视为 -1）。
 * @param root local:// 根
 * @returns 最大编号；无溢出文件 -1
 */
export function scanMaxSpillId(root: string): number {
  let maxId = -1;
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return maxId;
  }
  for (const name of names) {
    const id = spillIdOfFileName(name);
    if (id !== undefined && id > maxId) {
      maxId = id;
    }
  }
  return maxId;
}

/** local:// 溢出编号分配器 */
export interface LocalSpillAllocator {
  /**
   * 认领下一个空闲编号并创建空占位文件（排他创建，已存在的编号跳过）。
   * @returns 编号与根内绝对路径
   */
  reserve(): { id: string; path: string };
}

/**
 * 创建根级溢出编号分配器：首次认领扫描既有文件名求 max + 1，此后单调递增；
 * 排他创建保证与并发分配及模型写入都不冲突。
 * @param root local:// 根（首次认领时创建）
 * @returns 编号分配器
 */
export function createLocalSpillAllocator(root: string): LocalSpillAllocator {
  let nextId: number | null = null;
  return {
    reserve(): { id: string; path: string } {
      mkdirSync(root, { recursive: true });
      if (nextId === null) {
        nextId = scanMaxSpillId(root) + 1;
      }
      for (;;) {
        const id = String(nextId);
        nextId += 1;
        const filePath = path.join(root, spillFileName(id));
        try {
          const handle = openSync(filePath, 'wx');
          closeSync(handle);
          return { id, path: filePath };
        } catch (error) {
          // info 编号已被既有文件占用：跳过继续找下一个（绝不覆盖）
          if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error;
        }
      }
    },
  };
}
