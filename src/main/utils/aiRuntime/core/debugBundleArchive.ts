/**
 * 调试包归档：把调试包、会话、产物、日志尾与环境摘要打成 tar.gz。
 *
 * 口径：
 * - 归档名固定 `<线程>-<13 位时间戳>.tar.gz`，仅清理本模块命名的产物；
 * - 内容采集与脱敏由 debugBundleArchiveStaging 负责；
 * - 缺失会话/产物/日志不阻断归档，记录告警；
 * - 归档失败降级为空路径，不抛错。
 */
import * as fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import * as tar from 'tar';

import type { DebugBundle } from './debugBundleCore';
import { debugBundleFileStem } from './debugBundleFileStore';
import {
  stageArtifacts,
  stageLogs,
  stageMetadata,
  stageSession,
  type DebugArchiveSourceInput,
} from './debugBundleArchiveStaging';

/** 归档文件名匹配（线程 id + 13 位时间戳 + .tar.gz） */
export const DEBUG_BUNDLE_ARCHIVE_FILE_RE = /-\d{10,}\.tar\.gz$/;

/** 归档入参 */
export interface CreateDebugBundleArchiveInput extends DebugArchiveSourceInput {
  /** 输出目录 */
  dir: string;
  /** 线程 id（用于文件名） */
  threadId: string;
  /** 调试包 */
  bundle: DebugBundle;
  /** 当前时间 */
  now?: () => number;
}

/** 归档结论 */
export interface DebugBundleArchiveResult {
  /** 产物路径（完全失败为 null） */
  path: string | null;
  /** 是否降级 */
  degraded: boolean;
  /** 已收录条目 */
  files: string[];
  /** 采集告警 */
  warnings: string[];
}

/** 打包暂存目录为 tar.gz */
async function packStaging(staging: string, outputPath: string): Promise<void> {
  const entries = await fs.readdir(staging);
  await tar.create({ gzip: true, file: outputPath, cwd: staging, portable: true }, entries);
}

/**
 * 生成调试包归档。
 * @param input 目录、线程、内容来源与时间
 * @returns 归档结论（失败不抛错）
 */
export async function createDebugBundleArchive(
  input: CreateDebugBundleArchiveInput,
): Promise<DebugBundleArchiveResult> {
  const now = input.now ?? Date.now;
  const warnings: string[] = [];
  const files: string[] = [];
  const stem = debugBundleFileStem(input.threadId);
  const outputPath = path.join(input.dir, `${stem}-${now()}.tar.gz`);
  const staging = path.join(input.dir, `.staging-${randomUUID()}`);
  try {
    await fs.mkdir(input.dir, { recursive: true });
    await fs.mkdir(staging, { recursive: true });
    files.push(...(await stageMetadata(input, staging)));
    if (await stageSession(input, staging, warnings)) {
      files.push('session.jsonl');
    }
    files.push(...(await stageArtifacts(input, staging, warnings)));
    const logEntry = await stageLogs(input, staging, warnings);
    if (logEntry) {
      files.push(logEntry);
    }
    await packStaging(staging, outputPath);
    return { path: outputPath, degraded: false, files, warnings };
  } catch {
    warnings.push('归档打包失败', '已降级为空路径');
    return { path: null, degraded: true, files: [], warnings };
  } finally {
    await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
  }
}
