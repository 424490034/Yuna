/**
 * 调试包归档暂存：会话、产物、日志尾、环境与系统摘要写入暂存目录。
 *
 * 口径：
 * - 日志按 2 MiB / 5000 行双重上限取尾部，环境变量走白名单 + 脱敏；
 * - 缺失会话/产物/日志不阻断归档，记录告警；
 * - 超大与不可读产物跳过并记告警。
 */
import * as fs from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import path from 'node:path';

import { serializeDebugBundle, type DebugBundle } from './debugBundleCore';
import { trimDebugBundleForSize } from './debugBundleStoreCore';
import { sanitizeDebugEnv } from './debugBundleEnvCore';
import {
  readLogTail,
  readLogTailFromText,
  DEBUG_LOG_MAX_BYTES,
  DEBUG_LOG_MAX_LINES,
} from './debugBundleTailCore';

/** 单个产物文件大小上限（8 MiB） */
const MAX_ARTIFACT_FILE_BYTES = 8 * 1024 * 1024;

/** 单次最多收录的日志文件数 */
const MAX_LOG_FILES = 20;

/** 单次最多收录的产物文件数 */
const MAX_ARTIFACT_FILES = 2000;

/** 归档暂存输入（归档入参的结构子集） */
export interface DebugArchiveSourceInput {
  /** 调试包 */
  bundle: DebugBundle;
  /** 会话 JSONL 路径（可选） */
  sessionFile?: string;
  /** 会话产物目录（可选） */
  artifactsDir?: string;
  /** 日志目录（可选） */
  logsDir?: string;
  /** 环境变量（缺省读取 process.env） */
  env?: Record<string, string | undefined>;
  /** 附加文本文件（键为单层文件名，内容由调用方负责脱敏） */
  extraFiles?: Readonly<Record<string, string>>;
}

/** 写入会话文件，缺失记告警 */
export async function stageSession(
  input: DebugArchiveSourceInput,
  staging: string,
  warnings: string[],
): Promise<boolean> {
  if (!input.sessionFile) {
    return false;
  }
  try {
    const content = await fs.readFile(input.sessionFile, 'utf8');
    await fs.writeFile(path.join(staging, 'session.jsonl'), content, 'utf8');
    return true;
  } catch {
    warnings.push(`session 读取失败：${path.basename(input.sessionFile)}`);
    return false;
  }
}

/** 递归收集产物文件，跳过超大与不可读文件 */
async function collectArtifacts(input: {
  source: string;
  target: string;
  root: string;
  files: string[];
  warnings: string[];
}): Promise<void> {
  let entries: Dirent[];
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

/** 收录产物目录 */
export async function stageArtifacts(
  input: DebugArchiveSourceInput,
  staging: string,
  warnings: string[],
): Promise<string[]> {
  if (!input.artifactsDir) {
    return [];
  }
  const files: string[] = [];
  await fs.mkdir(path.join(staging, 'artifacts'), { recursive: true });
  await collectArtifacts({
    source: input.artifactsDir,
    target: path.join(staging, 'artifacts'),
    root: staging,
    files,
    warnings,
  });
  return files;
}

/** 列出日志文件（递归） */
async function collectLogFiles(dir: string): Promise<Array<{ filePath: string; name: string; mtimeMs: number }>> {
  const found: Array<{ filePath: string; name: string; mtimeMs: number }> = [];
  let entries: Dirent[];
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

/** 汇总日志尾部：逐文件截断后拼接，整体再按上限截尾 */
export async function stageLogs(
  input: DebugArchiveSourceInput,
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
  const chunks: string[] = [];
  for (const file of files.slice(-MAX_LOG_FILES)) {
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
export async function stageMetadata(input: DebugArchiveSourceInput, staging: string): Promise<string[]> {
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
  const files = ['env.json', 'system.json', 'debug-bundle.json'];
  // info 附加文件仅允许单层安全文件名，避免路径穿越
  for (const [name, content] of Object.entries(input.extraFiles ?? {})) {
    if (!/^[A-Za-z0-9._-]+$/.test(name) || name.startsWith('.')) {
      continue;
    }
    await fs.writeFile(path.join(staging, name), content, 'utf8');
    files.push(name);
  }
  return files;
}
