/**
 * 会话包 tar 归档打包核心
 *
 * 口径：
 * - 归档成员固定为 manifest.json、session.jsonl、artifacts/**、blobs/**；
 * - blob 按 sha256 去重，打包前从本地 blob 存储读取；
 * - 归档先写临时文件再改名，失败不留半成品。
 */

import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { create as createTar } from 'tar';

import { BlobRegistry, blobStoreDirForSessionsRoot } from '../chat/blobRegistryCore';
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
      collectArchiveBlobHashes(await fs.readFile(source, 'utf8'), hashes);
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
    const bytes = registry.get(hash);
    if (!bytes) {
      missingBlobs.push(hash);
      continue;
    }
    const target = path.join(stagingDir, SESSION_ARCHIVE_BLOBS_PREFIX, hash);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    blobCount += 1;
  }
  return { blobCount, missingBlobs };
}

/** 写入 tar 归档（临时文件 + 改名） */
async function writeArchive(stagingDir: string, archiveFile: string): Promise<void> {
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
    await createTar({ file: tempArchive, cwd: stagingDir, portable: true }, members);
    await fs.rename(tempArchive, archiveFile);
  } catch (error) {
    await fs.rm(tempArchive, { force: true });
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
  const { bytes, text, header } = await readArchiveSessionHeader(sessionFile);
  const manifest = buildManifest(input, header);
  const artifactsDir = input.artifactsDir
    ? path.resolve(input.artifactsDir)
    : sessionFile.slice(0, -'.jsonl'.length);
  const storeDir =
    input.blobStoreDir ?? blobStoreDirForSessionsRoot(path.dirname(path.dirname(sessionFile)));
  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-pack-'));
  try {
    await fs.writeFile(
      path.join(stagingDir, SESSION_ARCHIVE_MANIFEST_MEMBER),
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );
    await fs.writeFile(path.join(stagingDir, SESSION_ARCHIVE_SESSION_MEMBER), bytes);
    const hashes = new Set<string>();
    collectArchiveBlobHashes(text, hashes);
    const artifactCount = await stageArtifacts(artifactsDir, stagingDir, hashes);
    const blobs = await stageBlobs([...hashes], storeDir, stagingDir);
    await writeArchive(stagingDir, archiveFile);
    return {
      archivePath: archiveFile,
      id: manifest.id,
      artifactCount,
      blobCount: blobs.blobCount,
      missingBlobs: blobs.missingBlobs,
    };
  } finally {
    await fs.rm(stagingDir, { recursive: true, force: true });
  }
}
