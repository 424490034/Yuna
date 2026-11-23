// info 审批记录存储：把请求/结算写成会话 custom entry，并提供按会话回放读取

import {
  appendCustomEntry,
  readSessionEntries,
  sessionFilePath,
  type SessionThreadMeta,
} from './sessionStoreCore';
import {
  buildToolApprovalRequestedPayload,
  buildToolApprovalResolvedPayload,
  readToolApprovalRecords,
  replayToolApprovalRecords,
  type ToolApprovalRecord,
  type ToolApprovalRequestedInput,
  type ToolApprovalReplayEntry,
  type ToolApprovalResolvedInput,
} from './toolApprovalRecordsCore';

/** 审批记录存储上下文 */
export interface ToolApprovalRecordStoreContext {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
  /** 线程 id */
  threadId: string;
}

/** 追加结果 */
export interface ToolApprovalRecordWriteResult {
  /** 是否写入成功 */
  ok: boolean;
  /** 新 entry id（失败为空串） */
  id: string;
}

/**
 * 追加审批请求记录（会话文件缺失时自动创建）。
 * @param input 存储上下文与请求事件
 * @returns 写入结果
 */
export async function appendToolApprovalRequested(
  input: ToolApprovalRecordStoreContext & { event: ToolApprovalRequestedInput },
): Promise<ToolApprovalRecordWriteResult> {
  const result = await appendCustomEntry({
    root: input.root,
    meta: input.meta,
    threadId: input.threadId,
    data: buildToolApprovalRequestedPayload(input.event),
  });
  return { ok: result.ok, id: result.id };
}

/**
 * 追加审批结算记录（会话文件缺失时自动创建）。
 * @param input 存储上下文与结算事件
 * @returns 写入结果
 */
export async function appendToolApprovalResolved(
  input: ToolApprovalRecordStoreContext & { event: ToolApprovalResolvedInput },
): Promise<ToolApprovalRecordWriteResult> {
  const result = await appendCustomEntry({
    root: input.root,
    meta: input.meta,
    threadId: input.threadId,
    data: buildToolApprovalResolvedPayload(input.event),
  });
  return { ok: result.ok, id: result.id };
}

/**
 * 读取会话内审批记录（已解析，时间正序）。
 * @param context 存储上下文
 * @returns 审批记录
 */
export async function loadToolApprovalRecords(
  context: ToolApprovalRecordStoreContext,
): Promise<ToolApprovalRecord[]> {
  const file = sessionFilePath({
    root: context.root,
    workspaceKey: context.meta.workspaceKey,
    threadId: context.threadId,
  });
  const entries = await readSessionEntries(file);
  return readToolApprovalRecords(entries);
}

/**
 * 读取并回放会话内审批记录（按审批 id 合并请求与结算）。
 * @param context 存储上下文
 * @returns 回放结果
 */
export async function loadToolApprovalReplay(
  context: ToolApprovalRecordStoreContext,
): Promise<ToolApprovalReplayEntry[]> {
  const records = await loadToolApprovalRecords(context);
  return replayToolApprovalRecords(records);
}
