/**
 * 会话包业务编排
 *
 * 口径：
 * - 导出从会话存储读取真实 entries，密封后写入 .ypack 文件；
 * - 导入先做路径边界校验，再按密封格式复核后返回载荷；
 * - 子会话树与生命周期在此暴露为稳定能力，供 RPC 复用。
 */

import { createSessionPack, openSessionPack } from './sessionPackCore';
import { resolveSessionPackFile } from './sessionPackPathCore';
import type { SessionPackStorage } from './sessionPackStorage';
import type {
  SessionPackAttachmentInput,
  SessionPackOpenResult,
  SessionPackSession,
} from './sessionPackTypes';
import {
  buildSubSessionTree,
} from './subSessionTreeCore';
import { applySubSessionLifecycle } from './subSessionLifecycleCore';
import { collectSubSessionTranscripts } from './subSessionTranscriptCore';
import type {
  CollectSubSessionTranscriptsInput,
  SubSessionTranscriptCollection,
} from './subSessionTranscriptTypes';
import type {
  ApplySubSessionLifecycleInput,
  BuildSubSessionTreeOptions,
  SubSessionLifecycleResult,
  SubSessionRecord,
  SubSessionTree,
} from './subSessionTreeTypes';

/** 导出会话包入参 */
export interface ExportSessionPackFileInput {
  /** 存储适配层 */
  storage: SessionPackStorage;
  /** 导出目录 */
  outputDirectory: string;
  /** 包文件名 */
  fileName: string;
  /** 会话摘要 */
  session: SessionPackSession;
  /** 工作区键 */
  workspaceKey: string;
  /** 线程 id */
  threadId: string;
  /** 附件描述 */
  attachments?: ReadonlyArray<SessionPackAttachmentInput>;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
}

/** 导出会话包结论 */
export interface ExportSessionPackFileResult {
  /** 包文件绝对路径 */
  filePath: string;
  /** 载荷字节数 */
  payloadBytes: number;
  /** 载荷校验值 */
  checksum: string;
}

/** 导入会话包入参 */
export interface ImportSessionPackFileInput {
  /** 存储适配层 */
  storage: SessionPackStorage;
  /** 包所在目录 */
  directory: string;
  /** 包文件名 */
  fileName: string;
  /** 目标工作区键（提供时把载荷还原成本地会话） */
  workspaceKey?: string;
  /** 目标线程 id（缺省沿用包内会话 id） */
  threadId?: string;
  /** 最大载荷字节数 */
  maxPayloadBytes?: number;
}

/** 导入会话包结论 */
export interface ImportSessionPackFileResult extends SessionPackOpenResult {
  /** 包文件绝对路径 */
  filePath: string;
  /** 是否已还原为本地会话 */
  restored: boolean;
  /** 还原后的本地线程 id */
  threadId?: string;
  /** 还原后的本地会话文件路径 */
  sessionFilePath?: string;
}

/** 合法线程 id 形状 */
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

/** 清洗线程 id 非法字符 */
function sanitizeThreadId(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 128);
}

/** 选择不冲突的本地线程 id */
async function resolveImportThreadId(input: {
  storage: SessionPackStorage;
  workspaceKey: string;
  base: string;
}): Promise<string> {
  const base = sanitizeThreadId(input.base) || 'session-pack';
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    if (!SESSION_ID_RE.test(candidate)) {
      continue;
    }
    if (!(await input.storage.sessionExists({ workspaceKey: input.workspaceKey, threadId: candidate }))) {
      return candidate;
    }
  }
  throw new Error('无法分配本地会话文件名');
}

/** 导出线程会话包到文件 */
export async function exportSessionPackFile(
  input: ExportSessionPackFileInput,
): Promise<ExportSessionPackFileResult> {
  const entries = await input.storage.readEntries({
    workspaceKey: input.workspaceKey,
    threadId: input.threadId,
  });
  if (entries.length === 0) {
    throw new Error(`会话暂无可导出的条目：${input.threadId}`);
  }
  const sealed = createSessionPack({
    session: input.session,
    entries,
    attachments: input.attachments,
    maxPayloadBytes: input.maxPayloadBytes,
  });
  const filePath = await input.storage.writePack({
    directory: input.outputDirectory,
    fileName: input.fileName,
    text: sealed.text,
  });
  return { filePath, payloadBytes: sealed.payloadBytes, checksum: sealed.checksum };
}

/** 从文件导入会话包（提供工作区键时还原为本地会话） */
export async function importSessionPackFile(
  input: ImportSessionPackFileInput,
): Promise<ImportSessionPackFileResult> {
  const filePath = resolveSessionPackFile({
    directory: input.directory,
    fileName: input.fileName,
  });
  const text = await input.storage.readPack(filePath);
  const opened = openSessionPack(text, { maxPayloadBytes: input.maxPayloadBytes });
  const workspaceKey = input.workspaceKey?.trim() ?? '';
  if (!workspaceKey) {
    return { ...opened, filePath, restored: false };
  }
  const threadId = await resolveImportThreadId({
    storage: input.storage,
    workspaceKey,
    base: input.threadId?.trim() || opened.payload.session.threadId,
  });
  const sessionFilePath = await input.storage.writeSession({
    workspaceKey,
    threadId,
    title: opened.payload.session.title || threadId,
    createdAt: opened.payload.session.createdAt,
    entries: opened.payload.entries,
  });
  return {
    ...opened,
    filePath,
    restored: true,
    threadId,
    sessionFilePath,
  };
}

/** 构建子会话树 */
export function buildSessionPackSubTree(
  records: readonly SubSessionRecord[],
  options: BuildSubSessionTreeOptions = {},
): SubSessionTree {
  return buildSubSessionTree(records, options);
}

/** 应用子会话生命周期策略 */
export function applySessionPackLifecycle(
  input: ApplySubSessionLifecycleInput,
): SubSessionLifecycleResult {
  return applySubSessionLifecycle(input);
}

/** 收集线程子会话与顾问转录 */
export async function collectSessionPackTranscripts(
  input: CollectSubSessionTranscriptsInput,
): Promise<SubSessionTranscriptCollection> {
  return collectSubSessionTranscripts(input);
}
