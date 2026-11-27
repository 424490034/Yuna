/**
 * 会话包 tar 归档打包核心
 *
 * 口径：
 * - 归档成员固定为 manifest.json、session.jsonl、artifacts/**、blobs/**；
 * - blob 按 sha256 去重，打包前从本地 blob 存储读取；
 * - 归档先写临时文件再改名，失败不留半成品。
 */

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';

import { create as createTar } from 'tar';

import { BlobRegistry, blobStoreDirForSessionsRoot } from '../chat/blobRegistryCore';
import { compressArchive, type ArchiveCompressionResult } from './sessionArchiveCompressCore';
import { readSessionHeaderId, tryClaimSession } from './sessionClaimCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import {
  SESSION_ARCHIVE_ARTIFACTS_PREFIX,
  SESSION_ARCHIVE_BLOBS_PREFIX,
  SESSION_ARCHIVE_MANIFEST_MEMBER,
  SESSION_ARCHIVE_SESSION_MEMBER,
  SESSION_ARCHIVE_VERSION,
  type PackSessionArchiveInput,
  type PackSessionArchiveResult,
  type SessionArchiveManifest,
} from './sessionPackArchiveTypes';
import { SessionPackError } from './sessionPackTypes';

/** blob 引用匹配：兼容 blob:// 与 blob:sha256: 两种写法 */
const BLOB_REF_RE = /\bblob:(?:\/\/|sha256:)([a-f0-9]{64})\b/g;

/** 文本类附件扩展名 */
const TEXT_EXTENSIONS = new Set(['.jsonl', '.md', '.txt', '.json']);

/** 收集文本中的 blob 摘要 */
export function collectArchiveBlobHashes(text: string, into: Set<string>): void {
  for (const match of text.matchAll(BLOB_REF_RE)) {
    into.add(match[1]);
  }
}

/** 递归列出目录内文件（斜杠分隔相对路径，跳过符号链接） */
export async function listArchiveFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  const walk = async (relative: string): Promise<void> => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(relative ? path.join(dir, relative) : dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(child);
      } else if (entry.isFile()) {
        files.push(child);
      }
    }
  };
  await walk('');
  return files;
}

/** 计算字节内容 sha256 */
export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** 读取会话文件头并校验 */
export async function readArchiveSessionHeader(sessionFile: string): Promise<{
  bytes: Buffer;
  text: string;
  header: ReturnType<typeof parseHeaderLineSafe>;
}> {
  let bytes: Buffer;
  try {
    bytes = await fs.readFile(sessionFile);
  } catch {
    throw new SessionPackError('SESSION_FILE_MISSING', `会话文件不存在：${sessionFile}`);
  }
  const text = bytes.toString('utf8');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const header = parseHeaderLineSafe(firstLine);
  if (header.damaged || !header.threadId) {
    throw new SessionPackError('ARCHIVE_SESSION_INVALID', `会话文件缺少有效头：${sessionFile}`);
  }
  return { bytes, text, header };
}

/**
 * 流式扫描文本文件中的 blob 引用（逐行，不整块读入内存）。
 * @param filePath 文本文件
 * @param into 摘要收集集合
 */
export async function collectBlobHashesFromTextFile(filePath: string, into: Set<string>): Promise<void> {
  const lines = createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      collectArchiveBlobHashes(line, into);
    }
  } finally {
    lines.close();
  }
}

/**
 * 流式扫描会话文件：读取头部并收集全量 blob 引用（常量内存）。
 * @param sessionFile 会话 JSONL 文件
 * @returns 头部与 blob 摘要集合
 */
export async function scanArchiveSessionFile(sessionFile: string): Promise<{
  header: ReturnType<typeof parseHeaderLineSafe>;
  hashes: Set<string>;
}> {
  const hashes = new Set<string>();
  let firstLine = '';
  let sawFirstLine = false;
  const lines = createInterface({ input: createReadStream(sessionFile), crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!sawFirstLine) {
        firstLine = line;
        sawFirstLine = true;
      }
      collectArchiveBlobHashes(line, hashes);
    }
  } catch {
    throw new SessionPackError('SESSION_FILE_MISSING', `会话文件不存在：${sessionFile}`);
  } finally {
    lines.close();
  }
  const header = parseHeaderLineSafe(firstLine);
  if (header.damaged || !header.threadId) {
    throw new SessionPackError('ARCHIVE_SESSION_INVALID', `会话文件缺少有效头：${sessionFile}`);
  }
  return { header, hashes };
}

/** 构造归档清单 */
function buildManifest(
  input: PackSessionArchiveInput,
  header: ReturnType<typeof parseHeaderLineSafe>,
): SessionArchiveManifest {
  return {
    version: SESSION_ARCHIVE_VERSION,
    id: header.threadId,
    cwd: input.cwd ?? header.workspaceKey,
    title: header.title,
    workspaceKey: header.workspaceKey,
    createdAt: header.createdAt,
    runtime: input.runtime ?? 'yuna',
  };
}

/** 复制附件到暂存目录并收集 blob 引用 */
async function stageArtifacts(
  artifactsDir: string,
  stagingDir: string,
  hashes: Set<string>,
): Promise<number> {
  const files = await listArchiveFiles(artifactsDir);
  for (const relative of files) {
    const source = path.join(artifactsDir, ...relative.split('/'));
    const target = path.join(stagingDir, SESSION_ARCHIVE_ARTIFACTS_PREFIX, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
    if (TEXT_EXTENSIONS.has(path.extname(relative).toLowerCase())) {
      // info 逐行流式扫描 blob 引用，避免整块读入大附件
      await collectBlobHashesFromTextFile(source, hashes);
    }
  }
  return files.length;
}

/** 写入去重后的 blob 文件 */
async function stageBlobs(
  hashes: readonly string[],
  storeDir: string,
  stagingDir: string,
): Promise<{ blobCount: number; missingBlobs: string[] }> {
  const registry = new BlobRegistry({ dir: storeDir });
  const missingBlobs: string[] = [];
  let blobCount = 0;
  for (const hash of [...hashes].sort()) {
    // info 流式读取 blob 并写入暂存，避免整块读入内存
    const stream = await registry.getStream(hash);
    if (!stream) {
      missingBlobs.push(hash);
      continue;
    }
    const target = path.join(stagingDir, SESSION_ARCHIVE_BLOBS_PREFIX, hash);
    await fs.mkdir(path.dirname(target), { recursive: true });
    try {
      await pipeline(stream, createWriteStream(target));
    } catch {
      // info 读取中途失败：按缺失处理并清理半成品
      stream.destroy();
      await fs.rm(target, { force: true }).catch(() => undefined);
      missingBlobs.push(hash);
      continue;
    }
    blobCount += 1;
  }
  return { blobCount, missingBlobs };
}

/** 归档写入结论 */
interface WriteArchiveResult {
  // info 是否执行压缩
  compressed: boolean;
  // info 压缩摘要（仅压缩时返回）
  sha256?: string;
  // info 归档字节数（仅压缩时返回）
  bytes?: number;
}

/** 写入 tar 归档（临时文件 + 改名；可选流式压缩） */
async function writeArchive(
  stagingDir: string,
  archiveFile: string,
  options: { compress?: boolean; useWorkerCompression?: boolean },
): Promise<WriteArchiveResult> {
  await fs.mkdir(path.dirname(archiveFile), { recursive: true });
  const tempArchive = `${archiveFile}.${process.pid}.tmp`;
  const members = [SESSION_ARCHIVE_MANIFEST_MEMBER, SESSION_ARCHIVE_SESSION_MEMBER];
  for (const dirName of ['artifacts', 'blobs']) {
    try {
      const stat = await fs.stat(path.join(stagingDir, dirName));
      if (stat.isDirectory()) members.push(dirName);
    } catch {
      // 空目录不写入归档
    }
  }
  try {
    // info 先写未压缩 tar，再按需流式压缩，兼容旧读取路径（tar 库自动识别 gzip）
    await createTar({ file: tempArchive, cwd: stagingDir, portable: true }, members);
    if (options.compress === true) {
      const gzipTemp = `${tempArchive}.gz`;
      const compressed: ArchiveCompressionResult = await compressArchive({
        sourceFile: tempArchive,
        targetFile: gzipTemp,
        useWorker: options.useWorkerCompression !== false,
      });
      await fs.rm(tempArchive, { force: true });
      await fs.rename(gzipTemp, archiveFile);
      return { compressed: true, sha256: compressed.sha256, bytes: compressed.bytes };
    }
    await fs.rename(tempArchive, archiveFile);
    return { compressed: false };
  } catch (error) {
    await fs.rm(tempArchive, { force: true });
    await fs.rm(`${tempArchive}.gz`, { force: true });
    throw error;
  }
}

/**
 * 打包会话为 tar 归档
 *
 * @param input 打包入参
 * @returns 归档路径与计数
 */
export async function packSessionArchive(
  input: PackSessionArchiveInput,
): Promise<PackSessionArchiveResult> {
  const sessionFile = path.resolve(input.sessionFile);
  const archiveFile = path.resolve(input.archiveFile);
  const artifactsDir = input.artifactsDir
    ? path.resolve(input.artifactsDir)
    : sessionFile.slice(0, -'.jsonl'.length);
  const storeDir =
    input.blobStoreDir ?? blobStoreDirForSessionsRoot(path.dirname(path.dirname(sessionFile)));
  // info 先取会话租约：并发归档同一会话只允许一方成功，失败方快速返回
  const sessionId = readSessionHeaderId(sessionFile);
  const claim =
    sessionId !== undefined
      ? tryClaimSession({
          sessionId,
          sessionPath: sessionFile,
          ...(input.leaseDir ? { lockDir: input.leaseDir } : {}),
        })
      : null;
  if (sessionId !== undefined && claim === null) {
    throw new SessionPackError(
      'SESSION_CLAIMED',
      `会话 ${sessionId} 正在被其他归档占用，已跳过`,
    );
  }
  try {
    const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-pack-'));
    try {
      // info 会话文件先以流式复制落暂存，避免整块读入内存
      const stagedSession = path.join(stagingDir, SESSION_ARCHIVE_SESSION_MEMBER);
      try {
        await fs.copyFile(sessionFile, stagedSession);
      } catch {
        throw new SessionPackError('SESSION_FILE_MISSING', `会话文件不存在：${sessionFile}`);
      }
      // info 从暂存副本逐行扫描头部与 blob 引用，保证清单/摘要与归档字节一致
      const { header, hashes } = await scanArchiveSessionFile(stagedSession);
      const manifest = buildManifest(input, header);
      await fs.writeFile(
        path.join(stagingDir, SESSION_ARCHIVE_MANIFEST_MEMBER),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf8',
      );
      const artifactCount = await stageArtifacts(artifactsDir, stagingDir, hashes);
      const blobs = await stageBlobs([...hashes], storeDir, stagingDir);
      const archive = await writeArchive(stagingDir, archiveFile, {
        compress: input.compress === true,
        useWorkerCompression: input.useWorkerCompression,
      });
      return {
        archivePath: archiveFile,
        id: manifest.id,
        artifactCount,
        blobCount: blobs.blobCount,
        missingBlobs: blobs.missingBlobs,
        compressed: archive.compressed,
        ...(archive.sha256 !== undefined ? { archiveSha256: archive.sha256 } : {}),
        ...(archive.bytes !== undefined ? { archiveBytes: archive.bytes } : {}),
      };
    } finally {
      await fs.rm(stagingDir, { recursive: true, force: true });
    }
  } finally {
    claim?.release();
  }
}
