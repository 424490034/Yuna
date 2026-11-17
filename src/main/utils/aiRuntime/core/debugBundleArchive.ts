/**
 * 调试包归档：把调试包、会话、产物、日志尾与环境摘要打成 tar.gz。
 *
 * 口径：
 * - 归档名固定 `<线程>-<13 位时间戳>.tar.gz`，仅清理本模块命名的产物；
 * - 日志按 2 MiB / 5000 行双重上限取尾部，环境变量走白名单 + 脱敏；
 * - 缺失会话/产物/日志不阻断归档，记录告警；
 * - 归档失败降级为空路径，不抛错。
 */
import * as fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import * as tar from 'tar';

import { serializeDebugBundle, type DebugBundle } from './debugBundleCore';
import { debugBundleFileStem } from './debugBundleFileStore';
import { trimDebugBundleForSize } from './debugBundleStoreCore';
import { sanitizeDebugEnv } from './debugBundleEnvCore';
import {
  readLogTail,
  readLogTailFromText,
  DEBUG_LOG_MAX_BYTES,
  DEBUG_LOG_MAX_LINES,
} from './debugBundleTailCore';

/** 归档文件名匹配（线程 id + 13 位时间戳 + .tar.gz） */
export const DEBUG_BUNDLE_ARCHIVE_FILE_RE = /-\d{10,}\.tar\.gz$/;

/** 单个产物文件大小上限（8 MiB） */
const MAX_ARTIFACT_FILE_BYTES = 8 * 1024 * 1024;

/** 单次最多收录的日志文件数 */
const MAX_LOG_FILES = 20;

/** 单次最多收录的产物文件数 */
const MAX_ARTIFACT_FILES = 2000;

/** 归档入参 */
export interface CreateDebugBundleArchiveInput {
  /** 输出目录 */
  dir: string;
  /** 线程 id（用于文件名） */
  threadId: string;
  /** 调试包 */
  bundle: DebugBundle;
  /** 会话 JSONL 路径（可选） */
  sessionFile?: string;
  /** 会话产物目录（可选） */
  artifactsDir?: string;
  /** 日志目录（可选，递归取最新日志尾） */
  logsDir?: string;
  /** 环境变量（缺省读取 process.env） */
  env?: Record<string, string | undefined>;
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

/** 写入会话文件，缺失记告警 */
async function stageSession(input: CreateDebugBundleArchiveInput, staging: string, warnings: string[]): Promise<void> {
  if (!input.sessionFile) {
    return;
  }
  try {
    const content = await fs.readFile(input.sessionFile, 'utf8');
    await fs.writeFile(path.join(staging, 'session.jsonl'), content, 'utf8');
  } catch {
    warnings.push(`session 读取失败：${path.basename(input.sessionFile)}`);
  }
}

/** 递归收集产物文件，跳过超大与不可读文件 */
async function collectArtifacts(
  input: { source: string; target: string; root: string; files: string[]; warnings: string[] },
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(input.source, { withFileTypes: true });
  } catch {
    input.warnings.push(`artifacts 目录不可读：${path.basename(input.source)}`);
    return;
  }
  for (const entry of entries) {
    if (input.files.length >= MAX_ARTIFACT_FILES) {
      input.warnings.push('artifacts 已达条目上限，余量跳过');
      return;
    }
    const sourcePath = path.join(input.source, entry.name);
    const targetPath = path.join(input.target, entry.name);
    if (entry.isDirectory()) {
      await collectArtifacts({
        source: sourcePath,
        target: targetPath,
        root: input.root,
        files: input.files,
        warnings: input.warnings,
      });
      continue;
    }
    if (!entry.isFile()) {
      continue;
    }
    try {
      const info = await fs.stat(sourcePath);
      if (info.size > MAX_ARTIFACT_FILE_BYTES) {
        input.warnings.push(`artifacts 跳过超大文件：${entry.name}`);
        continue;
      }
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.copyFile(sourcePath, targetPath);
      input.files.push(path.relative(input.root, targetPath).replaceAll('\\', '/'));
    } catch {
      input.warnings.push(`artifacts 跳过不可读文件：${entry.name}`);
    }
  }
}

/** 列出日志文件（按修改时间升序，仅取最新若干） */
async function collectLogFiles(dir: string): Promise<Array<{ filePath: string; name: string; mtimeMs: number }>> {
  const found: Array<{ filePath: string; name: string; mtimeMs: number }> = [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const filePath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...(await collectLogFiles(filePath)));
      continue;
    }
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.log')) {
      continue;
    }
    try {
      const info = await fs.stat(filePath);
      found.push({ filePath, name: entry.name, mtimeMs: info.mtimeMs });
    } catch {
      // 列目录与 stat 之间被删除，跳过
    }
  }
  return found;
}

/** 汇总日志尾部：逐文件按上限截断后拼接，整体再按字节上限截尾 */
async function stageLogs(
  input: CreateDebugBundleArchiveInput,
  staging: string,
  warnings: string[],
): Promise<string | undefined> {
  if (!input.logsDir) {
    return undefined;
  }
  const files = await collectLogFiles(input.logsDir);
  if (files.length === 0) {
    warnings.push('未找到日志文件');
    return undefined;
  }
  files.sort((left, right) => left.mtimeMs - right.mtimeMs);
  const newest = files.slice(-MAX_LOG_FILES);
  const chunks: string[] = [];
  for (const file of newest) {
    const tail = await readLogTail(file.filePath, {
      maxBytes: DEBUG_LOG_MAX_BYTES,
      maxLines: DEBUG_LOG_MAX_LINES,
    });
    if (tail) {
      chunks.push(`===== ${file.name} =====\n${tail}`);
    }
  }
  if (chunks.length === 0) {
    return undefined;
  }
  const bounded = readLogTailFromText(chunks.join('\n\n'), {
    maxBytes: DEBUG_LOG_MAX_BYTES,
    maxLines: DEBUG_LOG_MAX_LINES,
  });
  await fs.writeFile(path.join(staging, 'logs.txt'), bounded, 'utf8');
  return 'logs.txt';
}

/** 写入固定辅助文件（环境/系统/调试包） */
async function stageMetadata(
  input: CreateDebugBundleArchiveInput,
  staging: string,
): Promise<string[]> {
  await fs.writeFile(
    path.join(staging, 'env.json'),
    JSON.stringify(sanitizeDebugEnv(input.env ?? process.env), null, 2),
    'utf8',
  );
  await fs.writeFile(
    path.join(staging, 'system.json'),
    JSON.stringify(
      {
        platform: process.platform,
        arch: process.arch,
        node: process.version,
        versions: input.bundle.versions,
      },
      null,
      2,
    ),
    'utf8',
  );
  const trimmed = trimDebugBundleForSize({ bundle: input.bundle, maxBytes: DEBUG_LOG_MAX_BYTES });
  await fs.writeFile(path.join(staging, 'debug-bundle.json'), serializeDebugBundle(trimmed.bundle), 'utf8');
  return ['env.json', 'system.json', 'debug-bundle.json'];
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
    await stageSession(input, staging, warnings);
    if (input.sessionFile) {
      try {
        await fs.access(path.join(staging, 'session.jsonl'));
        files.push('session.jsonl');
      } catch {
        // 会话缺失已记告警
      }
    }
    if (input.artifactsDir) {
      const artifactFiles: string[] = [];
      await fs.mkdir(path.join(staging, 'artifacts'), { recursive: true });
      await collectArtifacts({
        source: input.artifactsDir,
        target: path.join(staging, 'artifacts'),
        root: staging,
        files: artifactFiles,
        warnings,
      });
      files.push(...artifactFiles);
    }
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

/** 计算归档内容的稳定摘要（便于排查重复包） */
export function debugBundleArchiveDigest(files: readonly string[]): string {
  return createHash('sha256').update([...files].sort().join('|'), 'utf8').digest('hex');
}
