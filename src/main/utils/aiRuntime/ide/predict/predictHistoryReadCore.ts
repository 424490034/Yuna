/**
 * 预测历史读取核心：根目录边界校验、按偏移读取完整行与容量窗口控制。
 */

import fs from 'node:fs';
import path from 'node:path';

/** 数值收敛选项 */
export interface HistoryClampOptions {
  /** 原始值 */
  value: number | undefined;
  /** 缺省值 */
  fallback: number;
  /** 下界 */
  min: number;
  /** 上界 */
  max: number;
}

/** 读取块选项 */
export interface ReadHistoryChunkOptions {
  /** 文件路径 */
  filePath: string;
  /** 起始偏移 */
  offset: number;
  /** 文件大小 */
  size: number;
  /** 字节上限 */
  maxFileBytes: number;
  /** 行数上限 */
  maxLines: number;
}

/** 读取块结果 */
export interface ReadHistoryChunkResult {
  /** 完整行 */
  lines: string[];
  /** 已消费字节 */
  consumedBytes: number;
  /** 是否因上限留下内容 */
  capped: boolean;
  /** 是否跳过超长行片段 */
  skippedOversized: boolean;
}

/**
 * 将数值收敛到整数区间。
 * @param options 收敛选项
 * @returns 收敛后的整数
 */
export function clampHistoryNumber(options: HistoryClampOptions): number {
  if (options.value === undefined || !Number.isFinite(options.value)) {
    return options.fallback;
  }
  return Math.min(options.max, Math.max(options.min, Math.floor(options.value)));
}

/**
 * 判断路径是否位于根目录内。
 * @param target 目标绝对路径
 * @param roots 根目录绝对路径
 * @returns 是否位于任一根目录内
 */
function isWithinRoots(target: string, roots: string[]): boolean {
  for (const root of roots) {
    /** 相对路径 */
    const relative = path.relative(root, target);
    if (relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))) {
      return true;
    }
  }
  return false;
}

/**
 * 解析并校验历史文件路径，越界时返回 null。
 * @param filePath 原始路径
 * @param roots 允许的根目录
 * @returns 安全的绝对路径或 null
 */
export function resolveHistoryPath(filePath: string, roots: string[]): string | null {
  /** 绝对目标路径 */
  const absolute = path.resolve(filePath);
  /** 绝对根目录 */
  const absoluteRoots = roots.map((root) => path.resolve(root));
  if (!isWithinRoots(absolute, absoluteRoots)) {
    return null;
  }
  try {
    /** 真实目标路径 */
    const realTarget = fs.realpathSync(absolute);
    /** 真实根目录 */
    const realRoots = absoluteRoots.map((root) => {
      try {
        return fs.realpathSync(root);
      } catch {
        return root;
      }
    });
    return isWithinRoots(realTarget, realRoots) ? realTarget : null;
  } catch {
    // info 文件尚不存在时仅按字面路径判定
    return absolute;
  }
}

/**
 * 从指定偏移读取完整行，尾部未闭合内容不消费。
 * @param options 读取选项
 * @returns 读取结果
 */
export function readHistoryChunk(options: ReadHistoryChunkOptions): ReadHistoryChunkResult {
  /** 剩余字节 */
  const remaining = Math.max(0, options.size - options.offset);
  if (remaining === 0) {
    return { lines: [], consumedBytes: 0, capped: false, skippedOversized: false };
  }
  /** 本次读取窗口 */
  const windowBytes = Math.min(Math.max(1, options.maxFileBytes), remaining);
  /** 读取缓冲 */
  const buffer = Buffer.alloc(windowBytes);
  /** 文件描述符 */
  const fd = fs.openSync(options.filePath, 'r');
  let bytesRead = 0;
  try {
    bytesRead = fs.readSync(fd, buffer, 0, windowBytes, options.offset);
  } finally {
    fs.closeSync(fd);
  }
  if (bytesRead <= 0) {
    return { lines: [], consumedBytes: 0, capped: false, skippedOversized: false };
  }
  /** 有效视图 */
  const view = buffer.subarray(0, bytesRead);
  /** 已找到换行数 */
  let newlineCount = 0;
  /** 最后消费的换行位置 */
  let lastNewline = -1;
  for (let index = 0; index < view.length && newlineCount < options.maxLines; index += 1) {
    if (view[index] === 0x0a) {
      newlineCount += 1;
      lastNewline = index;
    }
  }
  if (lastNewline < 0) {
    // info 读到文件末尾仍无换行时不消费未闭合尾行
    if (options.offset + bytesRead >= options.size) {
      return { lines: [], consumedBytes: 0, capped: false, skippedOversized: false };
    }
    // info 超长行超过读取窗口时跳过窗口片段以继续推进
    return { lines: [], consumedBytes: bytesRead, capped: true, skippedOversized: true };
  }
  /** 已消费字节 */
  const consumedBytes = lastNewline + 1;
  /** 完整文本 */
  const text = view.subarray(0, consumedBytes).toString('utf8');
  /** 去 BOM 后的文本 */
  const decoded = options.offset === 0 ? text.replace(/^\uFEFF/, '') : text;
  /** 行数组 */
  const lines = decoded.split('\n');
  if (lines[lines.length - 1] === '') {
    lines.pop();
  }
  return {
    lines,
    consumedBytes,
    capped: options.offset + consumedBytes < options.size,
    skippedOversized: false,
  };
}
