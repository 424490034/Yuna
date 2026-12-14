// info 内容美化文件夹监听（应用侧轮询）
// info 用途：启用内容美化时接管 filee watch，新文件逐份走完整转换管线（含模型处理）
// info 输出目录默认 <folder>/converted；开启 moveOriginals 时转换后的原文件移到 <folder>/originals

import path from 'node:path';
import fs from 'node:fs/promises';

import { aiLogger } from '../logger';
import { normalizeExt } from './formatCleanCore';
import { collectSettleReady, type SettleEntry } from './officeWatch';
import type { FileeFileResult } from './types';

/** 轮询间隔与文件稳定判定时长（默认值，可由调用方覆盖以便测试） */
const DEFAULT_SCAN_INTERVAL_MS = 2_000;
const DEFAULT_SETTLE_MS = 2_000;

/** 监听句柄 */
export interface ContentWatchHandle {
  /** 停止监听 */
  stop: () => void;
}

/** 启动内容美化文件夹监听 */
export function startContentWatch(input: {
  /** 监听目录 */
  folder: string;
  /** 目标格式 */
  target: string;
  /** 输出目录（缺省 <folder>/converted） */
  outputDir?: string;
  /** 转换后是否移走原文件 */
  moveOriginals?: boolean;
  /** 转换执行器（由任务管理器注入，复用完整转换管线） */
  convert: (sources: string[], target: string, outputDir: string) => Promise<FileeFileResult[]>;
  /** 逐文件结果回调 */
  onResult: (result: FileeFileResult) => void;
  /** 取消判定 */
  isCancelled: () => boolean;
  /** 轮询间隔（毫秒，默认 2000） */
  scanIntervalMs?: number;
  /** 文件稳定判定时长（毫秒，默认 2000） */
  settleMs?: number;
}): ContentWatchHandle {
  const scanIntervalMs = Math.max(20, input.scanIntervalMs ?? DEFAULT_SCAN_INTERVAL_MS);
  const settleMs = Math.max(20, input.settleMs ?? DEFAULT_SETTLE_MS);
  const folder = path.resolve(input.folder);
  const outputDir = input.outputDir ? path.resolve(input.outputDir) : path.join(folder, 'converted');
  const originalsDir = path.join(folder, 'originals');
  const targetExt = normalizeExt(input.target);
  const processed = new Set<string>();
  // info 本监听产出的文件路径（小写），避免产物回落源目录时被再次转换
  const produced = new Set<string>();
  let pending = new Map<string, SettleEntry>();
  let busy = false;
  let stopped = false;
  let firstScan = true;

  // info 生成不冲突的目标路径（重名追加序号）
  const uniquePath = async (dir: string, fileName: string): Promise<string> => {
    await fs.mkdir(dir, { recursive: true });
    const ext = path.extname(fileName);
    const base = path.basename(fileName, ext);
    let seq = 0;
    for (;;) {
      const candidate = seq === 0 ? path.join(dir, fileName) : path.join(dir, `${base} (${seq})${ext}`);
      try {
        await fs.access(candidate);
      } catch {
        return candidate;
      }
      seq += 1;
    }
  };

  // info 移动原文件到 originals（可选）
  const moveOriginal = async (sourcePath: string): Promise<void> => {
    if (!input.moveOriginals) return;
    const target = await uniquePath(originalsDir, path.basename(sourcePath));
    await fs.rename(sourcePath, target).catch(async () => {
      await fs.copyFile(sourcePath, target);
      await fs.rm(sourcePath, { force: true });
    });
  };

  // info 扫描目录下普通文件（跳过隐藏文件与输出/原件目录）
  const scan = async (): Promise<void> => {
    if (stopped || input.isCancelled() || busy) return;
    let entries: import('node:fs').Dirent[] = [];
    try {
      entries = await fs.readdir(folder, { withFileTypes: true });
    } catch {
      return;
    }
    const files: Array<{ path: string; size: number; mtimeMs: number }> = [];
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (entry.name.startsWith('.')) continue;
      const resolved = path.resolve(path.join(folder, entry.name));
      const parent = path.dirname(resolved).toLowerCase();
      // info 跳过输出目录与原件目录内的文件
      if (parent === outputDir.toLowerCase() || parent === originalsDir.toLowerCase()) continue;
      // info 跳过本监听自己产出的文件与已等于目标格式的文件，避免自循环
      if (produced.has(resolved.toLowerCase())) continue;
      if (targetExt && normalizeExt(path.extname(entry.name)) === targetExt) continue;
      try {
        const stat = await fs.stat(resolved);
        files.push({ path: resolved, size: stat.size, mtimeMs: stat.mtimeMs });
      } catch {
        // info 读取失败忽略该文件
      }
    }
    // info 首轮且未开启 move-originals 时忽略既有文件，避免批量误转
    if (firstScan) {
      if (!input.moveOriginals) {
        for (const file of files) processed.add(file.path);
      }
      firstScan = false;
    }
    const { ready, pending: nextPending } = collectSettleReady({
      now: Date.now(),
      settleMs,
      files,
      pending,
      processed,
    });
    pending = nextPending;
    if (ready.length === 0) return;
    busy = true;
    try {
      for (const file of ready) {
        if (stopped || input.isCancelled()) break;
        try {
          const results = await input.convert([file], input.target, outputDir);
          const result = results[0] ?? { source: file, error: 'conversion failed' };
          if (result.output) produced.add(path.resolve(result.output).toLowerCase());
          input.onResult(result);
          if (!result.error) {
            await moveOriginal(file);
          }
        } catch (error: unknown) {
          input.onResult({
            source: file,
            error: error instanceof Error ? error.message : String(error),
          });
        } finally {
          // info 无论成功失败都标记已处理，避免稳定判定反复重试同一文件
          processed.add(file);
        }
      }
    } catch (error: unknown) {
      aiLogger.warn('[filee] content watch convert failed:', error);
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(() => {
    void scan();
  }, scanIntervalMs);
  (timer as unknown as { unref?: () => void }).unref?.();
  void scan();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
    },
  };
}
