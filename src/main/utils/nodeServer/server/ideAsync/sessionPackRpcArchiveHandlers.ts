/**
 * 会话包归档与转录 RPC 处理
 *
 * 口径：
 * - 归档导出读取真实会话文件、转录目录与 blob 存储；
 * - 归档导入先校验后落盘，返回新的本地会话身份；
 * - 转录收集返回树结构与损坏上报。
 */

import { sanitizeTranscriptFilePart } from '../../../aiRuntime/ide/chat/subAgentTranscriptCore';
import { searchArchiveSessions } from '../../../aiRuntime/ide/session/sessionArchiveSearchCore';
import { readArchiveTranscript } from '../../../aiRuntime/ide/session/sessionArchiveTranscriptCore';
import type {
  TranscriptDetail,
  TranscriptDetailRequest,
  TranscriptKind,
  TranscriptTurns,
} from '../../../aiRuntime/ide/session/sessionArchiveTranscriptTypes';
import {
  packSessionArchiveFile,
  unpackSessionArchiveFile,
} from '../../../aiRuntime/ide/session/sessionPackArchiveService';
import { collectSessionPackTranscripts } from '../../../aiRuntime/ide/session/sessionPackService';
import { resolveSessionArchiveFile } from '../../../aiRuntime/ide/session/sessionPackPathCore';
import { sessionFilePath } from '../../../aiRuntime/ide/session/sessionStoreCore';
import {
  asFiniteNumber,
  asString,
  defaultArchiveFileName,
  type SessionPackRpcDeps,
  type SessionPackRpcReq,
  type SessionPackRpcResp,
} from './sessionPackRpcShared';

/** 解析转录根目录 */
export function resolveTranscriptsRoot(deps: SessionPackRpcDeps): string {
  return deps.transcriptsRoot ?? `${deps.sessionRoot}/subagent_transcripts`;
}

/** 处理 tar 归档导出 */
export async function handleArchiveExport(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const threadId = asString(body.threadId);
  const workspaceKey = asString(body.workspaceKey);
  if (!threadId || !workspaceKey) {
    return { ok: false, error: '归档导出缺少 threadId/workspaceKey' };
  }
  const fileName = asString(body.fileName) || defaultArchiveFileName(threadId);
  const archiveFile = resolveSessionArchiveFile({
    directory: deps.packsDirectory,
    fileName,
  });
  const sessionFile = sessionFilePath({
    root: deps.sessionRoot,
    workspaceKey,
    threadId,
  });
  const artifactsDir = `${resolveTranscriptsRoot(deps)}/${sanitizeTranscriptFilePart(threadId)}`;
  const cwd = asString(body.cwd);
  const result = await packSessionArchiveFile({
    sessionFile,
    archiveFile,
    artifactsDir,
    ...(cwd ? { cwd } : {}),
    ...(body.compress === true ? { compress: true } : {}),
  });
  return {
    ok: true,
    path: result.archivePath,
    id: result.id,
    artifactCount: result.artifactCount,
    blobCount: result.blobCount,
    missingBlobs: result.missingBlobs,
    ...(result.compressed !== undefined ? { compressed: result.compressed } : {}),
    ...(result.archiveSha256 !== undefined ? { archiveSha256: result.archiveSha256 } : {}),
    ...(result.archiveBytes !== undefined ? { archiveBytes: result.archiveBytes } : {}),
  };
}

/** 处理 tar 归档导入 */
export async function handleArchiveImport(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const fileName = asString(body.fileName);
  const workspaceKey = asString(body.workspaceKey);
  if (!fileName) {
    return { ok: false, error: '归档导入缺少 fileName' };
  }
  if (!workspaceKey) {
    return { ok: false, error: '归档导入缺少 workspaceKey' };
  }
  const archiveFile = resolveSessionArchiveFile({
    directory: deps.packsDirectory,
    fileName,
  });
  const threadId = asString(body.threadId);
  const result = await unpackSessionArchiveFile({
    archiveFile,
    sessionRoot: deps.sessionRoot,
    workspaceKey,
    artifactsRoot: resolveTranscriptsRoot(deps),
    ...(threadId ? { threadId } : {}),
  });
  return {
    ok: true,
    threadId: result.threadId,
    filePath: result.sessionFile,
    artifactCount: result.artifactCount,
    blobCount: result.blobCount,
    dedupedBlobs: result.dedupedBlobs,
    unpackMode: result.mode,
  };
}

/** 转录级别集合 */
const TRANSCRIPT_LEVEL_SET: ReadonlySet<string> = new Set([
  'auto',
  'omit',
  'brief',
  'normal',
  'full',
]);

/** 转录种类集合 */
const TRANSCRIPT_KIND_LIST: readonly TranscriptKind[] = [
  'user',
  'assistant',
  'thinking',
  'call',
  'result',
];

/** 解析转录展示级别（非法值回落缺省 auto） */
function parseTranscriptDetail(value: unknown): TranscriptDetailRequest | undefined {
  if (typeof value === 'string') {
    return TRANSCRIPT_LEVEL_SET.has(value) ? (value as TranscriptDetailRequest) : undefined;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const detail: Partial<Record<TranscriptKind, TranscriptDetail | 'auto'>> = {};
  for (const kind of TRANSCRIPT_KIND_LIST) {
    const level = record[kind];
    if (typeof level === 'string' && TRANSCRIPT_LEVEL_SET.has(level)) {
      detail[kind] = level as TranscriptDetail | 'auto';
    }
  }
  return Object.keys(detail).length > 0 ? detail : undefined;
}

/** 解析转录轮次选择（单轮或二元闭区间） */
function parseTranscriptTurns(value: unknown): TranscriptTurns | undefined {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }
  if (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((item) => typeof item === 'number' && Number.isInteger(item))
  ) {
    return [value[0] as number, value[1] as number] as const;
  }
  return undefined;
}

/** 处理预算化转录查看 */
export async function handleArchiveTranscript(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const id = asString(body.threadId) || asString(body.id);
  if (!id) {
    return { ok: false, error: '转录查看缺少 threadId' };
  }
  const workspaceKey = asString(body.workspaceKey);
  const detail = parseTranscriptDetail(body.detail);
  const turns = parseTranscriptTurns(body.turns);
  const budget = asFiniteNumber(body.budget);
  const transcript = await readArchiveTranscript({
    id,
    sessionsRoot: deps.sessionRoot,
    ...(workspaceKey ? { workspaceKey } : {}),
    ...(detail !== undefined ? { detail } : {}),
    ...(turns !== undefined ? { turns } : {}),
    ...(budget !== undefined ? { budget } : {}),
  });
  return { ok: true, text: transcript.text, transcript };
}

/** 处理归档会话检索（标题 + 转录，索引先增量追平磁盘） */
export async function handleArchiveSearch(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const query = asString(body.query);
  if (!query) {
    return { ok: true, records: [], text: '', caughtUp: true };
  }
  const workspaceKey = asString(body.workspaceKey);
  const limit = asFiniteNumber(body.limit);
  const perSessionMessages = asFiniteNumber(body.perSessionMessages);
  const result = await searchArchiveSessions({
    query,
    sessionsRoot: deps.sessionRoot,
    ...(workspaceKey ? { workspaceKey } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(perSessionMessages !== undefined ? { perSessionMessages } : {}),
  });
  return {
    ok: true,
    records: result.records,
    text: result.text,
    caughtUp: result.caughtUp,
  };
}

/** 处理子会话/顾问转录收集 */
export async function handleSubSessionTranscripts(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const threadId = asString(body.threadId);
  if (!threadId) {
    return { ok: false, error: '转录收集缺少 threadId' };
  }
  const maxDepth = asFiniteNumber(body.maxDepth);
  const collection = await collectSessionPackTranscripts({
    transcriptsRoot: resolveTranscriptsRoot(deps),
    threadId,
    includeAdvisors: body.includeAdvisors !== false,
    ...(maxDepth !== undefined ? { maxDepth } : {}),
  });
  return { ok: true, tree: collection.tree, transcripts: collection };
}
