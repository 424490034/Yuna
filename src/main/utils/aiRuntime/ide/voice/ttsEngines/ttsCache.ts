/**
 * TTS 合成磁盘缓存：按「引擎 + 模型/音色 + 语速 + 音量 + 文本」命中已合成 WAV。
 *
 * 缓存位于 userData/tts-cache，所有引擎共用同一目录与容量上限；
 * 写入使用临时文件原子改名，超容量按最近访问时间淘汰。
 */

import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { DEFAULT_TTS_CACHE_LIMIT_MB } from '../../../../../../shared/ide/voiceTtsSettings';

/** 缓存引擎标识 */
export type TtsCacheEngine = 'edge' | 'local' | 'gptsovits';

/** 缓存默认容量上限（字节） */
export const DEFAULT_TTS_CACHE_LIMIT_BYTES =
  DEFAULT_TTS_CACHE_LIMIT_MB * 1024 * 1024;

/** 缓存键参数 */
export interface TtsCacheKeyInput {
  /** 引擎标识 */
  engine: TtsCacheEngine;
  /** 模型或音色标识 */
  model?: string;
  /** 音色标识 */
  voice?: string;
  /** 语速（生效值） */
  rate?: number | null;
  /** 音量 0-100 */
  volume?: number | null;
  /** 额外失效维度（如 GPT 权重路径） */
  extra?: string;
  /** 待合成文本 */
  text: string;
}

/** 缓存占用统计 */
export interface TtsCacheUsage {
  /** 占用字节数 */
  bytes: number;
  /** 文件数 */
  files: number;
}

/** TTS 缓存目录（userData/tts-cache） */
export const resolveTtsCacheDir = (): string =>
  path.join(app.getPath('userData'), 'tts-cache');

/** 数值转缓存键片段 */
const part = (value: string | number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value);

/**
 * 构建缓存键
 * @param input 引擎与语音参数
 * @returns sha256 摘要
 */
export const buildTtsCacheKey = (input: TtsCacheKeyInput): string => {
  const payload = [
    input.engine,
    part(input.model),
    part(input.voice),
    part(input.rate),
    part(input.volume),
    part(input.extra),
    input.text,
  ].join('\u0000');
  return createHash('sha256').update(payload, 'utf8').digest('hex');
};

/**
 * 查找缓存文件
 * @param key 缓存键
 * @param dir 缓存目录
 * @returns 命中返回绝对路径，否则 null
 */
export const findTtsCache = async (
  key: string,
  dir: string,
): Promise<string | null> => {
  const target = path.join(dir, `${key}.wav`);
  try {
    const stat = await fs.stat(target);
    if (stat.size <= 0) {
      return null;
    }
    // info 命中即刷新访问时间，容量淘汰按最近使用排序
    const now = new Date();
    await fs.utimes(target, now, now);
    return target;
  } catch {
    return null;
  }
};

/**
 * 写入缓存（复制源文件并原子落盘）
 * @param key 缓存键
 * @param sourcePath 已合成的 WAV 路径
 * @param dir 缓存目录
 * @param limitBytes 容量上限
 * @returns 缓存文件绝对路径
 */
export const storeTtsCache = async (
  key: string,
  sourcePath: string,
  dir: string,
  limitBytes: number = DEFAULT_TTS_CACHE_LIMIT_BYTES,
): Promise<string> => {
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, `${key}.wav`);
  const temp = path.join(dir, `.${key}.${randomUUID()}.tmp`);
  await fs.copyFile(sourcePath, temp);
  try {
    await fs.rename(temp, target);
  } catch {
    // info Windows 下目标已存在时先删除再改名
    await fs.rm(target, { force: true });
    await fs.rename(temp, target);
  }
  await pruneTtsCache(dir, limitBytes);
  return target;
};

/**
 * 按容量淘汰最久未使用的缓存文件
 * @param dir 缓存目录
 * @param limitBytes 容量上限
 */
export const pruneTtsCache = async (
  dir: string,
  limitBytes: number = DEFAULT_TTS_CACHE_LIMIT_BYTES,
): Promise<void> => {
  let entries: Array<{ file: string; size: number; mtimeMs: number }>;
  try {
    const names = await fs.readdir(dir);
    entries = [];
    const now = Date.now();
    for (const name of names) {
      const file = path.join(dir, name);
      if (name.startsWith('.') && name.endsWith('.tmp')) {
        // info 清理崩溃遗留的临时文件（仅清理 1 小时前的）
        try {
          const stat = await fs.stat(file);
          if (now - stat.mtimeMs > 3_600_000) {
            await fs.rm(file, { force: true });
          }
        } catch {
          // info 并发删除时忽略
        }
        continue;
      }
      if (!name.endsWith('.wav')) {
        continue;
      }
      try {
        const stat = await fs.stat(file);
        entries.push({ file, size: stat.size, mtimeMs: stat.mtimeMs });
      } catch {
        // info 文件被并发删除时跳过
      }
    }
  } catch {
    return;
  }
  let total = entries.reduce((sum, entry) => sum + entry.size, 0);
  if (total <= limitBytes) {
    return;
  }
  entries.sort((left, right) => left.mtimeMs - right.mtimeMs);
  for (const entry of entries) {
    if (total <= limitBytes) {
      break;
    }
    try {
      await fs.rm(entry.file, { force: true });
      total -= entry.size;
    } catch {
      // info 淘汰失败不影响本次播放
    }
  }
};

/**
 * 统计缓存占用
 * @param dir 缓存目录
 * @returns 占用字节数与文件数
 */
export const getTtsCacheUsage = async (dir: string): Promise<TtsCacheUsage> => {
  try {
    const names = await fs.readdir(dir);
    let bytes = 0;
    let files = 0;
    for (const name of names) {
      if (!name.endsWith('.wav')) {
        continue;
      }
      try {
        const stat = await fs.stat(path.join(dir, name));
        bytes += stat.size;
        files += 1;
      } catch {
        // info 文件被并发删除时跳过
      }
    }
    return { bytes, files };
  } catch {
    return { bytes: 0, files: 0 };
  }
};

/**
 * 清空缓存
 * @param dir 缓存目录
 * @returns 清理前后的占用
 */
export const clearTtsCache = async (
  dir: string,
): Promise<{ clearedBytes: number; clearedFiles: number }> => {
  const before = await getTtsCacheUsage(dir);
  try {
    const names = await fs.readdir(dir);
    for (const name of names) {
      if (!name.endsWith('.wav') && !name.endsWith('.tmp')) {
        continue;
      }
      try {
        await fs.rm(path.join(dir, name), { force: true });
      } catch {
        // info 单个文件删除失败不影响其余清理
      }
    }
  } catch {
    // info 目录不存在视为已清空
  }
  return { clearedBytes: before.bytes, clearedFiles: before.files };
};
