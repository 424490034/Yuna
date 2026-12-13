/**
 * 会话包 RPC 核心处理
 *
 * 口径：
 * - export 从会话存储读取真实 entries，密封后写入 .ypack 并返回路径；
 * - import 读取 .ypack 并复核格式后返回载荷与告警；
 * - subsession-tree / subsession-lifecycle 提供子会话树与归档/删除策略；
 * - 全部错误收敛为可读错误码，不向调用方抛出。
 */

import {
  applySessionPackLifecycle,
  buildSessionPackSubTree,
  exportSessionPackFile,
  importSessionPackFile,
} from '../../../aiRuntime/ide/session/sessionPackService';
import { listForeignSessions } from '../../../aiRuntime/ide/session/foreignSessionDiscoveryService';
import { importForeignSession } from '../../../aiRuntime/ide/session/foreignSessionImportService';
import {
  handleArchiveExport,
  handleArchiveImport,
  handleArchiveSearch,
  handleArchiveTranscript,
  handleSubSessionTranscripts,
} from './sessionPackRpcArchiveHandlers';
import {
  asFiniteNumber,
  asString,
  defaultFileName,
  isArchiveRequest,
  parseAttachments,
  parseChildPolicy,
  parseForeignSource,
  parseLifecycleAction,
  parseRecords,
  toErrorResponse,
  type SessionPackRpcDeps,
  type SessionPackRpcReq,
  type SessionPackRpcResp,
} from './sessionPackRpcShared';

/** 处理导出 */
async function handleExport(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const threadId = asString(body.threadId);
  const workspaceKey = asString(body.workspaceKey);
  const title = asString(body.title);
  const createdAt = asFiniteNumber(body.createdAt);
  if (!threadId || !workspaceKey || !title) {
    return { ok: false, error: '导出缺少 threadId/workspaceKey/title' };
  }
  if (createdAt === undefined) {
    return { ok: false, error: '导出缺少有效 createdAt' };
  }
  const cwd = asString(body.cwd);
  const maxPayloadBytes = asFiniteNumber(body.maxPayloadBytes);
  const result = await exportSessionPackFile({
    storage: deps.storage,
    outputDirectory: deps.packsDirectory,
    fileName: asString(body.fileName) || defaultFileName(threadId),
    session: {
      threadId,
      title,
      createdAt,
      workspaceKey,
      ...(cwd ? { cwd } : {}),
    },
    workspaceKey,
    threadId,
    attachments: parseAttachments(body.attachments),
    ...(maxPayloadBytes !== undefined ? { maxPayloadBytes } : {}),
  });
  return {
    ok: true,
    path: result.filePath,
    payloadBytes: result.payloadBytes,
    checksum: result.checksum,
  };
}

/** 处理导入 */
async function handleImport(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const fileName = asString(body.fileName);
  if (!fileName) {
    return { ok: false, error: '导入缺少 fileName' };
  }
  const workspaceKey = asString(body.workspaceKey);
  if (!workspaceKey) {
    return { ok: false, error: '导入缺少 workspaceKey' };
  }
  const threadId = asString(body.threadId);
  const maxPayloadBytes = asFiniteNumber(body.maxPayloadBytes);
  const result = await importSessionPackFile({
    storage: deps.storage,
    directory: deps.packsDirectory,
    fileName,
    workspaceKey,
    ...(threadId ? { threadId } : {}),
    ...(maxPayloadBytes !== undefined ? { maxPayloadBytes } : {}),
  });
  return {
    ok: true,
    filePath: result.filePath,
    restored: result.restored,
    ...(result.threadId ? { threadId: result.threadId } : {}),
    ...(result.sessionFilePath ? { sessionFilePath: result.sessionFilePath } : {}),
    payload: result.payload,
    warnings: result.warnings,
    payloadBytes: result.payloadBytes,
    checksum: result.checksum,
    formatVersion: result.formatVersion,
  };
}

/** 处理外部会话列表 */
async function handleForeignList(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const source = parseForeignSource(body.source);
  const maxSessions = asFiniteNumber(body.maxSessions);
  const sessions = await listForeignSessions({
    source,
    claudeRoot: deps.foreignClaudeRoot,
    codexRoot: deps.foreignCodexRoot,
    ...(deps.foreignAgyRoot ? { agyRoot: deps.foreignAgyRoot } : {}),
    sessionRoot: deps.sessionRoot,
    ...(maxSessions !== undefined ? { maxSessions } : {}),
  });
  return { ok: true, sessions };
}

/** 处理外部会话导入 */
async function handleForeignImport(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const source = parseForeignSource(body.source);
  const sourcePath = asString(body.sourcePath);
  const workspaceKey = asString(body.workspaceKey);
  if (!sourcePath || !workspaceKey) {
    return { ok: false, error: '导入缺少 sourcePath/workspaceKey' };
  }
  const result = await importForeignSession({
    source,
    sourcePath,
    workspaceKey,
    claudeRoot: deps.foreignClaudeRoot,
    codexRoot: deps.foreignCodexRoot,
    ...(deps.foreignAgyRoot ? { agyRoot: deps.foreignAgyRoot } : {}),
    sessionRoot: deps.sessionRoot,
    ...(asString(body.title) ? { title: asString(body.title) } : {}),
    ...(asString(body.threadId) ? { threadId: asString(body.threadId) } : {}),
  });
  return {
    ok: true,
    threadId: result.threadId,
    filePath: result.filePath,
    title: result.title,
    messageCount: result.messageCount,
    skipped: result.skipped,
    breadcrumb: result.breadcrumb,
  };
}

/**
 * 处理会话包 RPC 动作（默认路由与单测共用）
 *
 * @param body 请求体
 * @param deps 依赖
 */
export async function handleSessionPackRpc(
  body: SessionPackRpcReq,
  deps: SessionPackRpcDeps,
): Promise<SessionPackRpcResp> {
  const action = asString(body.action);
  try {
    if (action === 'archive-export') {
      return await handleArchiveExport(body, deps);
    }
    if (action === 'archive-import') {
      return await handleArchiveImport(body, deps);
    }
    if (action === 'archive-search') {
      return await handleArchiveSearch(body, deps);
    }
    if (action === 'archive-transcript') {
      return await handleArchiveTranscript(body, deps);
    }
    if (action === 'export') {
      return isArchiveRequest(body)
        ? await handleArchiveExport(body, deps)
        : await handleExport(body, deps);
    }
    if (action === 'import') {
      return isArchiveRequest(body)
        ? await handleArchiveImport(body, deps)
        : await handleImport(body, deps);
    }
    if (action === 'foreign-list') {
      return await handleForeignList(body, deps);
    }
    if (action === 'foreign-import') {
      return await handleForeignImport(body, deps);
    }
    if (action === 'subsession-transcripts') {
      return await handleSubSessionTranscripts(body, deps);
    }
    if (action === 'subsession-tree') {
      if (body.records === undefined && asString(body.threadId)) {
        return await handleSubSessionTranscripts(body, deps);
      }
      const maxDepth = asFiniteNumber(body.maxDepth);
      const tree = buildSessionPackSubTree(parseRecords(body.records), {
        ...(maxDepth !== undefined ? { maxDepth } : {}),
      });
      return { ok: true, tree };
    }
    if (action === 'subsession-lifecycle') {
      const tree = buildSessionPackSubTree(parseRecords(body.records));
      const childPolicy = parseChildPolicy(body.childPolicy);
      const result = applySessionPackLifecycle({
        tree,
        parentThreadId: asString(body.parentThreadId),
        action: parseLifecycleAction(body.lifecycleAction),
        ...(childPolicy ? { childPolicy } : {}),
      });
      return {
        ok: true,
        tree: result.tree,
        affectedThreadIds: result.affectedThreadIds,
      };
    }
    return { ok: false, error: `未知动作：${action || '(empty)'}` };
  } catch (error) {
    return toErrorResponse(error);
  }
}
