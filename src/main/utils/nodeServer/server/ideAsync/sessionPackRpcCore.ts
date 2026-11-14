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
import {
  asFiniteNumber,
  asString,
  defaultFileName,
  parseAttachments,
  parseChildPolicy,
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
  const maxPayloadBytes = asFiniteNumber(body.maxPayloadBytes);
  const result = await importSessionPackFile({
    storage: deps.storage,
    directory: deps.packsDirectory,
    fileName,
    ...(maxPayloadBytes !== undefined ? { maxPayloadBytes } : {}),
  });
  return {
    ok: true,
    filePath: result.filePath,
    payload: result.payload,
    warnings: result.warnings,
    payloadBytes: result.payloadBytes,
    checksum: result.checksum,
    formatVersion: result.formatVersion,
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
    if (action === 'export') {
      return await handleExport(body, deps);
    }
    if (action === 'import') {
      return await handleImport(body, deps);
    }
    if (action === 'subsession-tree') {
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
