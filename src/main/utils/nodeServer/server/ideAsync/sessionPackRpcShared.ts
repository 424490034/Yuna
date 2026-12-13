/**
 * 会话包 RPC 共享解析
 *
 * 口径：
 * - 请求体与响应体集中在类型文件声明；
 * - 入参解析只接受可序列化结构，非法输入转为可读错误；
 * - 错误统一收敛为稳定错误码。
 */

import {
  SessionPackError,
  type SessionPackAttachmentInput,
} from '../../../aiRuntime/ide/session/sessionPackTypes';
import {
  SubSessionTreeError,
  type SubSessionChildPolicy,
  type SubSessionLifecycleAction,
  type SubSessionRecord,
  type SubSessionStatus,
} from '../../../aiRuntime/ide/session/subSessionTreeTypes';
import {
  ForeignSessionError,
  type ForeignSessionSource,
} from '../../../aiRuntime/ide/session/foreignSessionTypes';
import type { SessionPackRpcReq, SessionPackRpcResp } from './sessionPackRpcTypes';

export type {
  SessionPackRpcDeps,
  SessionPackRpcReq,
  SessionPackRpcResp,
} from './sessionPackRpcTypes';

/** 读字符串 */
export function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 读有限数字 */
export function asFiniteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 规整包文件名（线程 id 派生时清洗非法字符） */
export function defaultFileName(threadId: string): string {
  const safe = threadId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safe || 'session'}.ypack`;
}

/** 规整 tar 归档文件名（线程 id 派生时清洗非法字符） */
export function defaultArchiveFileName(threadId: string): string {
  const safe = threadId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safe || 'session'}.tar`;
}

/** 判断请求是否走 tar 归档 */
export function isArchiveRequest(body: SessionPackRpcReq): boolean {
  const format = asString(body.format).toLowerCase();
  if (format === 'tar') {
    return true;
  }
  return asString(body.fileName).toLowerCase().endsWith('.tar');
}

/** 解析附件列表 */
export function parseAttachments(value: unknown): SessionPackAttachmentInput[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const attachments: SessionPackAttachmentInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const id = asString(record.id);
    const name = asString(record.name);
    if (!id || !name) continue;
    attachments.push({
      id,
      name,
      mode: record.mode === 'inline' ? 'inline' : 'reference',
      ...(typeof record.ref === 'string' ? { ref: record.ref } : {}),
      ...(typeof record.mimeType === 'string' ? { mimeType: record.mimeType } : {}),
      ...(typeof record.sizeBytes === 'number' ? { sizeBytes: record.sizeBytes } : {}),
      ...(typeof record.sha256 === 'string' ? { sha256: record.sha256 } : {}),
      ...(typeof record.dataBase64 === 'string' ? { dataBase64: record.dataBase64 } : {}),
    });
  }
  return attachments;
}

/** 解析子会话状态 */
function parseStatus(value: unknown): SubSessionStatus | undefined {
  return value === 'active' || value === 'archived' || value === 'deleted' || value === 'killed'
    ? value
    : undefined;
}

/** 解析子会话记录 */
export function parseRecords(value: unknown): SubSessionRecord[] {
  if (!Array.isArray(value)) {
    throw new Error('records 必须是数组');
  }
  const records: SubSessionRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      throw new Error('records 条目必须是对象');
    }
    const record = item as Record<string, unknown>;
    const threadId = asString(record.threadId);
    if (!threadId) {
      throw new Error('records 条目缺少 threadId');
    }
    const parentThreadId =
      record.parentThreadId === null
        ? null
        : typeof record.parentThreadId === 'string'
          ? record.parentThreadId
          : undefined;
    const status = parseStatus(record.status);
    records.push({
      threadId,
      ...(parentThreadId !== undefined ? { parentThreadId } : {}),
      ...(status ? { status } : {}),
    });
  }
  return records;
}

/** 解析生命周期动作 */
export function parseLifecycleAction(value: unknown): SubSessionLifecycleAction {
  if (value === 'delete' || value === 'archive') {
    return value;
  }
  throw new Error('lifecycleAction 必须是 delete 或 archive');
}

/** 解析子会话处置策略 */
export function parseChildPolicy(value: unknown): SubSessionChildPolicy | undefined {
  return value === 'cascade' || value === 'reparent' || value === 'detach' ? value : undefined;
}

/** 解析外部会话来源 */
export function parseForeignSource(value: unknown): ForeignSessionSource {
  const source = asString(value);
  if (source === 'claude' || source === 'codex' || source === 'agy') {
    return source;
  }
  throw new ForeignSessionError('UNKNOWN_SOURCE', `不支持的外部会话来源：${source || '(empty)'}`);
}

/** 归一错误响应 */
export function toErrorResponse(error: unknown): SessionPackRpcResp {
  if (error instanceof SessionPackError) {
    return { ok: false, code: error.code, error: error.message };
  }
  if (error instanceof SubSessionTreeError) {
    return { ok: false, code: error.code, error: error.message };
  }
  if (error instanceof ForeignSessionError) {
    return { ok: false, code: error.code, error: error.message };
  }
  if (error instanceof Error) {
    return { ok: false, error: error.message };
  }
  // info 跨运行域错误对象按可读 message 收敛
  if (error && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return { ok: false, error: (error as { message: string }).message };
  }
  return { ok: false, error: '会话包操作失败' };
}
