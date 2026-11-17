/**
 * 会话包 RPC 共享类型与解析
 *
 * 口径：
 * - 请求体与响应体集中声明，供核心处理器与路由共用；
 * - 入参解析只接受可序列化结构，非法输入转为可读错误；
 * - 错误统一收敛为稳定错误码。
 */

import type { SessionPackStorage } from '../../../aiRuntime/ide/session/sessionPackStorage';
import {
  SessionPackError,
  type SessionPackAttachmentInput,
  type SessionPackPayload,
  type SessionPackWarning,
} from '../../../aiRuntime/ide/session/sessionPackTypes';
import {
  SubSessionTreeError,
  type SubSessionChildPolicy,
  type SubSessionLifecycleAction,
  type SubSessionRecord,
  type SubSessionStatus,
  type SubSessionTree,
} from '../../../aiRuntime/ide/session/subSessionTreeTypes';
import type { SubSessionTranscriptCollection } from '../../../aiRuntime/ide/session/subSessionTranscriptTypes';
import {
  ForeignSessionError,
  type ForeignImportBreadcrumb,
  type ForeignSessionInfo,
  type ForeignSessionSource,
  type ForeignSkippedRecord,
} from '../../../aiRuntime/ide/session/foreignSessionTypes';

/** RPC 依赖 */
export interface SessionPackRpcDeps {
  /** 存储适配层 */
  storage: SessionPackStorage;
  /** 包文件目录 */
  packsDirectory: string;
  /** 本地会话存储根 */
  sessionRoot: string;
  /** Claude 外部会话根 */
  foreignClaudeRoot: string;
  /** Codex 外部会话根 */
  foreignCodexRoot: string;
  /** 子会话/顾问转录根（缺省由会话根派生） */
  transcriptsRoot?: string;
}

/** RPC 请求体 */
export type SessionPackRpcReq = {
  /** 动作 */
  action?: string;
  /** 线程 id */
  threadId?: string;
  /** 工作区键 */
  workspaceKey?: string;
  /** 会话标题 */
  title?: string;
  /** 创建时间 */
  createdAt?: number;
  /** 工作目录（相对路径） */
  cwd?: string;
  /** 包文件名 */
  fileName?: string;
  /** 包格式（text=既有文本包，tar=tar 归档） */
  format?: string;
  /** 附件描述 */
  attachments?: unknown;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
  /** 子会话记录 */
  records?: unknown;
  /** 父会话线程 id */
  parentThreadId?: string;
  /** 生命周期动作 */
  lifecycleAction?: string;
  /** 子会话处置策略 */
  childPolicy?: string;
  /** 树深度上限 */
  maxDepth?: number;
  /** 是否包含顾问转录 */
  includeAdvisors?: boolean;
  /** 外部会话来源 */
  source?: string;
  /** 外部会话文件路径 */
  sourcePath?: string;
  /** 外部会话列表条数上限 */
  maxSessions?: number;
};

/** RPC 响应 */
export interface SessionPackRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 稳定错误码 */
  code?: string;
  /** 导出文件路径 */
  path?: string;
  /** 导入文件路径 */
  filePath?: string;
  /** 导入载荷 */
  payload?: SessionPackPayload;
  /** 导入告警 */
  warnings?: SessionPackWarning[];
  /** 载荷字节数 */
  payloadBytes?: number;
  /** 载荷校验值 */
  checksum?: string;
  /** 包格式版本 */
  formatVersion?: number;
  /** 子会话树 */
  tree?: SubSessionTree;
  /** 子会话/顾问转录收集结果 */
  transcripts?: SubSessionTranscriptCollection;
  /** 受影响的会话 id */
  affectedThreadIds?: string[];
  /** 外部会话列表 */
  sessions?: ForeignSessionInfo[];
  /** 导入后的本地线程 id */
  threadId?: string;
  /** 导入后的标题 */
  title?: string;
  /** 导入的消息条数 */
  messageCount?: number;
  /** 外部记录跳过明细 */
  skipped?: ForeignSkippedRecord[];
  /** 导入面包屑 */
  breadcrumb?: ForeignImportBreadcrumb;
  /** 归档会话 id */
  id?: string;
  /** 归档附件数 */
  artifactCount?: number;
  /** 归档 blob 数 */
  blobCount?: number;
  /** 本地缺失的 blob 摘要 */
  missingBlobs?: string[];
  /** 解包命中去重的 blob 数 */
  dedupedBlobs?: number;
  /** 解包落位方式 */
  unpackMode?: string;
}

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
  if (source === 'claude' || source === 'codex') {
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
