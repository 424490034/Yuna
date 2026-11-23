/**
 * 会话包 tar 归档读取与校验核心
 *
 * 口径：
 * - 读取先列成员并校验路径，再解包到临时目录；
 * - 清单版本、会话头、会话 id 与每个 blob 的 sha256 全部通过后才返回；
 * - 任一校验失败都清理暂存目录并给出可读原因。
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { extract, list } from 'tar';

import {
  SESSION_ARCHIVE_ARTIFACTS_PREFIX,
  SESSION_ARCHIVE_BLOBS_PREFIX,
  SESSION_ARCHIVE_MANIFEST_MEMBER,
  SESSION_ARCHIVE_SESSION_MEMBER,
  SESSION_ARCHIVE_VERSION,
  type SessionArchiveContents,
  type SessionArchiveManifest,
} from './sessionPackArchiveTypes';
import { listArchiveFiles } from './sessionPackArchiveCore';
import { sha256OfFile } from './sessionArchiveCompressCore';
import { parseHeaderLineSafe } from './sessionJsonlCore';
import { SessionPackError } from './sessionPackTypes';

/** blob 文件名匹配 */
const BLOB_NAME_RE = /^[a-f0-9]{64}$/;

/** 会话 id 匹配 */
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 归档成员相对路径是否安全 */
function isSafeMemberPath(relative: string): boolean {
  if (!relative || relative.includes('\0') || relative.includes('\\')) {
    return false;
  }
  if (relative.startsWith('/') || /^[A-Za-z]:/.test(relative)) {
    return false;
  }
  return relative
    .split('/')
    .every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

/** 校验单个归档成员名 */
function assertMemberName(name: string, archiveFile: string): void {
  const normalized = name.replace(/\/+$/, '');
  if (normalized === SESSION_ARCHIVE_MANIFEST_MEMBER || normalized === SESSION_ARCHIVE_SESSION_MEMBER) {
    return;
  }
  if (normalized === 'artifacts' || normalized === 'blobs') {
    return;
  }
  if (normalized.startsWith(SESSION_ARCHIVE_ARTIFACTS_PREFIX)) {
    const relative = normalized.slice(SESSION_ARCHIVE_ARTIFACTS_PREFIX.length);
    if (relative === '' || isSafeMemberPath(relative)) {
      return;
    }
  }
  if (normalized.startsWith(SESSION_ARCHIVE_BLOBS_PREFIX)) {
    const relative = normalized.slice(SESSION_ARCHIVE_BLOBS_PREFIX.length);
    if (relative === '' || (isSafeMemberPath(relative) && BLOB_NAME_RE.test(relative))) {
      return;
    }
  }
  throw new SessionPackError(
    'UNSAFE_ARCHIVE_MEMBER',
    `归档成员非法：${archiveFile} 中的 ${name}`,
  );
}

/** 列出归档成员名 */
async function listArchiveMembers(archiveFile: string): Promise<string[]> {
  const names: string[] = [];
  let unsafeType: string | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      list(
        {
          file: archiveFile,
          onentry: (entry) => {
            if (entry.type !== 'File' && entry.type !== 'Directory') {
              unsafeType = entry.path;
              return;
            }
            names.push(entry.path);
          },
        },
        [],
        (error) => (error ? reject(error) : resolve()),
      );
    });
  } catch (error) {
    throw new SessionPackError(
      'INVALID_ARCHIVE',
      `归档损坏或不是合法 tar：${archiveFile}（${error instanceof Error ? error.message : String(error)}）`,
    );
  }
  if (unsafeType) {
    throw new SessionPackError('UNSAFE_ARCHIVE_MEMBER', `归档成员类型不支持：${unsafeType}`);
  }
  for (const name of names) {
    assertMemberName(name, archiveFile);
  }
  return names;
}

/** 解析并校验清单 */
function parseManifest(raw: string, archiveFile: string): SessionArchiveManifest {
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', `归档清单不是合法 JSON：${archiveFile}`);
  }
  if (!isRecord(value)) {
    throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', `归档清单不是对象：${archiveFile}`);
  }
  if (value.version !== SESSION_ARCHIVE_VERSION) {
    throw new SessionPackError(
      'ARCHIVE_MANIFEST_INVALID',
      `归档版本不兼容：${String(value.version)}（支持 ${SESSION_ARCHIVE_VERSION}）`,
    );
  }
  if (
    typeof value.id !== 'string' ||
    typeof value.cwd !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.workspaceKey !== 'string' ||
    typeof value.createdAt !== 'number' ||
    typeof value.runtime !== 'string'
  ) {
    throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', `归档清单字段缺失：${archiveFile}`);
  }
  if (!SESSION_ID_RE.test(value.id)) {
    throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', `归档会话 id 非法：${value.id}`);
  }
  return {
    version: value.version,
    id: value.id,
    cwd: value.cwd,
    title: value.title,
    workspaceKey: value.workspaceKey,
    createdAt: value.createdAt,
    runtime: value.runtime,
  };
}

/** 校验会话成员与清单 id 一致 */
async function verifySessionMember(stagingDir: string, manifest: SessionArchiveManifest): Promise<void> {
  let text: string;
  try {
    text = await fs.readFile(path.join(stagingDir, SESSION_ARCHIVE_SESSION_MEMBER), 'utf8');
  } catch {
    throw new SessionPackError('ARCHIVE_SESSION_MISSING', '归档缺少 session.jsonl');
  }
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const header = parseHeaderLineSafe(firstLine);
  if (header.damaged || !header.threadId) {
    throw new SessionPackError('ARCHIVE_SESSION_INVALID', '归档内的会话缺少有效头');
  }
  if (header.threadId !== manifest.id) {
    throw new SessionPackError(
      'ARCHIVE_ID_MISMATCH',
      `归档清单 id ${manifest.id} 与会话 id ${header.threadId} 不一致`,
    );
  }
}

/** 校验每个 blob 的文件名与内容摘要 */
async function verifyBlobs(stagingDir: string): Promise<number> {
  const blobsDir = path.join(stagingDir, 'blobs');
  const files = await listArchiveFiles(blobsDir);
  for (const relative of files) {
    if (!BLOB_NAME_RE.test(relative)) {
      throw new SessionPackError('UNSAFE_ARCHIVE_MEMBER', `blob 文件名非法：${relative}`);
    }
    // info 流式计算摘要（常量内存），避免整块读入大 blob
    const actual = await sha256OfFile(path.join(blobsDir, ...relative.split('/')));
    if (actual !== relative) {
      throw new SessionPackError(
        'ARCHIVE_BLOB_CHECKSUM_MISMATCH',
        `归档 blob ${relative} 校验失败（内容摘要为 ${actual}），未解包任何内容`,
      );
    }
  }
  return files.length;
}

/**
 * 读取并完整校验归档
 *
 * @param archiveFile 归档绝对路径
 * @returns 清单与暂存目录（调用方负责清理）
 */
export async function readSessionArchive(archiveFile: string): Promise<SessionArchiveContents> {
  const archive = path.resolve(archiveFile);
  try {
    const stat = await fs.stat(archive);
    if (!stat.isFile()) {
      throw new SessionPackError('INVALID_ARCHIVE', `归档不是文件：${archive}`);
    }
  } catch (error) {
    if (error instanceof SessionPackError) {
      throw error;
    }
    throw new SessionPackError('INVALID_ARCHIVE', `归档不存在：${archive}`);
  }
  const members = await listArchiveMembers(archive);
  if (members.length === 0) {
    throw new SessionPackError('INVALID_ARCHIVE', `归档损坏或为空：${archive}`);
  }
  if (!members.some((name) => name.replace(/\/+$/, '') === SESSION_ARCHIVE_MANIFEST_MEMBER)) {
    throw new SessionPackError('ARCHIVE_MANIFEST_MISSING', `归档缺少 manifest.json：${archive}`);
  }
  const stagingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-session-unpack-'));
  try {
    await extract({ file: archive, cwd: stagingDir });
    const manifestRaw = await fs
      .readFile(path.join(stagingDir, SESSION_ARCHIVE_MANIFEST_MEMBER), 'utf8')
      .catch(() => '');
    const manifest = parseManifest(manifestRaw, archive);
    await verifySessionMember(stagingDir, manifest);
    const blobCount = await verifyBlobs(stagingDir);
    const artifactCount = (await listArchiveFiles(path.join(stagingDir, 'artifacts'))).length;
    return { manifest, stagingDir, artifactCount, blobCount };
  } catch (error) {
    await fs.rm(stagingDir, { recursive: true, force: true });
    throw error;
  }
}
