/**
 * 会话包 tar 归档业务编排
 *
 * 口径：
 * - 打包从真实会话文件与会话目录读取，blob 走本地内容寻址存储；
 * - 解包先完整校验，再写会话、附件与 blob；
 * - 目标线程已存在时生成新线程 id，避免覆盖既有会话。
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { BlobRegistry, blobStoreDirForSessionsRoot } from '../chat/blobRegistryCore';
import { sanitizeTranscriptFilePart } from '../chat/subAgentTranscriptCore';
import { listArchiveFiles, packSessionArchive } from './sessionPackArchiveCore';
import { readSessionArchive } from './sessionPackArchiveReadCore';
import {
  SESSION_ARCHIVE_ARTIFACTS_PREFIX,
  SESSION_ARCHIVE_BLOBS_PREFIX,
  SESSION_ARCHIVE_SESSION_MEMBER,
  type PackSessionArchiveInput,
  type PackSessionArchiveResult,
  type UnpackSessionArchiveInput,
  type UnpackSessionArchiveResult,
} from './sessionPackArchiveTypes';
import { encodeHeaderLine, parseHeaderLineSafe } from './sessionJsonlCore';
import { sessionFilePath } from './sessionStoreCore';
import { SessionPackError } from './sessionPackTypes';

/** 会话 id 匹配 */
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** 判断路径是否存在 */
async function pathExists(target: string): Promise<boolean> {
  return fs.access(target).then(
    () => true,
    () => false,
  );
}

/** 选择不冲突的本地线程 id */
async function resolveThreadId(input: UnpackSessionArchiveInput, base: string): Promise<{
  threadId: string;
  mode: UnpackSessionArchiveResult['mode'];
}> {
  const root = path.resolve(input.sessionRoot);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    const file = sessionFilePath({
      root,
      workspaceKey: input.workspaceKey,
      threadId: candidate,
    });
    if (!(await pathExists(file))) {
      return { threadId: candidate, mode: attempt === 0 ? 'created' : 'forked' };
    }
  }
  throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', '无法分配本地会话文件名');
}

/** 按目标身份重写会话头 */
function rewriteHeader(text: string, input: {
  threadId: string;
  workspaceKey: string;
}): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const header = parseHeaderLineSafe(firstLine);
  if (header.threadId === input.threadId && header.workspaceKey === input.workspaceKey) {
    return text;
  }
  const newline = text.indexOf('\n');
  const body = newline >= 0 ? text.slice(newline + 1) : '';
  const encoded = encodeHeaderLine({
    threadId: input.threadId,
    workspaceKey: input.workspaceKey,
    title: header.title,
    createdAt: header.createdAt,
    ...(header.continuationOf ? { continuationOf: header.continuationOf } : {}),
  });
  return `${encoded}${body}`;
}

/** 恢复附件目录 */
async function restoreArtifacts(
  stagingDir: string,
  artifactsDir: string,
): Promise<number> {
  const files = await listArchiveFiles(path.join(stagingDir, 'artifacts'));
  for (const relative of files) {
    const source = path.join(stagingDir, SESSION_ARCHIVE_ARTIFACTS_PREFIX, ...relative.split('/'));
    const target = path.join(artifactsDir, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.copyFile(source, target);
  }
  return files.length;
}

/** 恢复 blob 并统计去重命中 */
async function restoreBlobs(
  stagingDir: string,
  storeDir: string,
): Promise<{ blobCount: number; dedupedBlobs: number }> {
  const registry = new BlobRegistry({ dir: storeDir });
  const files = await listArchiveFiles(path.join(stagingDir, 'blobs'));
  let dedupedBlobs = 0;
  for (const relative of files) {
    // info 流式导入已校验 blob（copyFile 不整块读入内存），同内容去重
    const result = await registry.importVerifiedFile(
      relative,
      path.join(stagingDir, SESSION_ARCHIVE_BLOBS_PREFIX, ...relative.split('/')),
    );
    if (result?.deduped) {
      dedupedBlobs += 1;
    }
  }
  return { blobCount: files.length, dedupedBlobs };
}

/**
 * 打包会话 tar 归档
 *
 * @param input 打包入参
 * @returns 打包结论
 */
export async function packSessionArchiveFile(
  input: PackSessionArchiveInput,
): Promise<PackSessionArchiveResult> {
  return packSessionArchive(input);
}

/**
 * 解包会话 tar 归档到本地会话根
 *
 * @param input 解包入参
 * @returns 解包结论
 */
export async function unpackSessionArchiveFile(
  input: UnpackSessionArchiveInput,
): Promise<UnpackSessionArchiveResult> {
  const sessionRoot = path.resolve(input.sessionRoot);
  const contents = await readSessionArchive(input.archiveFile);
  try {
    const base = (input.threadId ?? contents.manifest.id).trim();
    if (!SESSION_ID_RE.test(base)) {
      throw new SessionPackError('ARCHIVE_MANIFEST_INVALID', `目标线程 id 非法：${base}`);
    }
    const placement = await resolveThreadId(input, base);
    const sessionText = await fs.readFile(
      path.join(contents.stagingDir, SESSION_ARCHIVE_SESSION_MEMBER),
      'utf8',
    );
    const sessionFile = sessionFilePath({
      root: sessionRoot,
      workspaceKey: input.workspaceKey,
      threadId: placement.threadId,
    });
    const artifactsDir = input.artifactsRoot
      ? path.join(path.resolve(input.artifactsRoot), sanitizeTranscriptFilePart(placement.threadId))
      : sessionFile.slice(0, -'.jsonl'.length);
    const artifactCount = await restoreArtifacts(contents.stagingDir, artifactsDir);
    const storeDir =
      input.blobStoreDir ?? blobStoreDirForSessionsRoot(sessionRoot);
    const blobs = await restoreBlobs(contents.stagingDir, storeDir);
    // info 会话文件最后落盘：附件或 blob 失败时不会留下指向缺失内容的会话
    await fs.mkdir(path.dirname(sessionFile), { recursive: true });
    await fs.writeFile(
      sessionFile,
      rewriteHeader(sessionText, {
        threadId: placement.threadId,
        workspaceKey: input.workspaceKey,
      }),
      'utf8',
    );
    return {
      threadId: placement.threadId,
      sessionFile,
      artifactsDir,
      artifactCount,
      blobCount: blobs.blobCount,
      dedupedBlobs: blobs.dedupedBlobs,
      mode: placement.mode,
    };
  } finally {
    await fs.rm(contents.stagingDir, { recursive: true, force: true });
  }
}
