// info 审批记录宿主：订阅审批链事件，按线程上下文串行写入会话 JSONL

import * as path from 'node:path';

import {
  setToolApprovalRecordObserver,
  type ToolApprovalRecordEvent,
} from '../chat/agentInteractionCore';
import { sessionFilePath, type SessionThreadMeta } from './sessionStoreCore';
import {
  appendToolApprovalRequested,
  appendToolApprovalResolved,
} from './toolApprovalRecordsStore';
import type { ToolApprovalRecord } from '../stats/toolApprovalMergeCore';

/** 线程审批记录上下文 */
export interface ToolApprovalRecordHostContext {
  /** 会话存储根 */
  root: string;
  /** 线程元数据 */
  meta: SessionThreadMeta;
}

/** 审批审计片段（供持久账本 toolApprovals 数据面消费） */
export interface ToolApprovalAuditInput {
  /** 事件时刻 */
  at: number;
  /** 会话文件路径 */
  sessionFile: string;
  /** 会话所在目录 */
  folder: string;
  /** 归一后的审批增量片段 */
  record: ToolApprovalRecord;
}

/** 宿主装配参数 */
export interface ToolApprovalRecordHostOptions {
  /** 按线程解析存储上下文（缺失时跳过写入） */
  resolveContext: (threadId: string) => ToolApprovalRecordHostContext | null;
  /** 线程写入串行器（缺省直接执行） */
  enqueue?: (threadId: string, task: () => Promise<unknown>) => Promise<void>;
  /** 时间注入（测试用；缺省使用事件时间） */
  now?: () => number;
  /** 审批审计回调（写入用量账本审批片段；异常不影响审批主链） */
  audit?: (input: ToolApprovalAuditInput) => void;
}

/**
 * 把审批链事件转换为账本审批片段
 *
 * @param event 审批链事件
 * @param at 事件时刻
 * @param sessionFile 会话文件路径
 * @param folder 会话所在目录
 * @returns 审批增量片段
 */
function toAuditRecord(
  event: ToolApprovalRecordEvent,
  at: number,
  sessionFile: string,
  folder: string,
): ToolApprovalRecord {
  if (event.phase === 'requested') {
    const reason = event.detail ?? event.command ?? event.path;
    return {
      toolCallId: event.approvalId,
      sessionFile,
      folder,
      toolName: event.toolName,
      requestedAt: at,
      ...(reason ? { requestReason: reason } : {}),
    };
  }
  return {
    toolCallId: event.approvalId,
    sessionFile,
    folder,
    toolName: event.toolName,
    approved: event.approved,
    resolvedAt: at,
    ...(event.reason ? { resolveReason: event.reason } : {}),
  };
}

/** 宿主句柄 */
export interface ToolApprovalRecordHost {
  /** 注销事件订阅 */
  dispose: () => void;
  /** 等待已排队写入完成 */
  flush: () => Promise<void>;
}

/**
 * 安装审批记录宿主：审批链事件到达时落盘，写入失败静默不影响审批主链。
 * @param options 宿主装配参数
 * @returns 宿主句柄
 */
export function installToolApprovalRecordHost(
  options: ToolApprovalRecordHostOptions,
): ToolApprovalRecordHost {
  let chain: Promise<void> = Promise.resolve();
  const observer = (event: ToolApprovalRecordEvent): void => {
    try {
      const context = options.resolveContext(event.threadId);
      if (!context) {
        return;
      }
      const at = options.now?.() ?? event.at;
      // info 审批审计片段同步写入用量账本数据面（文件不可写时静默）
      if (options.audit) {
        const sessionFile = sessionFilePath({
          root: context.root,
          workspaceKey: context.meta.workspaceKey,
          threadId: event.threadId,
        });
        try {
          options.audit({
            at,
            sessionFile,
            folder: path.dirname(sessionFile),
            record: toAuditRecord(event, at, sessionFile, path.dirname(sessionFile)),
          });
        } catch {
          // info 审计失败不影响审批决策与会话落盘
        }
      }
      const write = (): Promise<unknown> => {
        if (event.phase === 'requested') {
          return appendToolApprovalRequested({
            root: context.root,
            meta: context.meta,
            threadId: event.threadId,
            event: {
              approvalId: event.approvalId,
              threadId: event.threadId,
              toolName: event.toolName,
              ...(event.command !== undefined ? { command: event.command } : {}),
              ...(event.path !== undefined ? { path: event.path } : {}),
              ...(event.detail !== undefined ? { detail: event.detail } : {}),
              ...(event.agentId !== undefined ? { agentId: event.agentId } : {}),
              requestedAt: at,
            },
          });
        }
        return appendToolApprovalResolved({
          root: context.root,
          meta: context.meta,
          threadId: event.threadId,
          event: {
            approvalId: event.approvalId,
            threadId: event.threadId,
            toolName: event.toolName,
            approved: event.approved,
            outcome: event.outcome,
            ...(event.reason !== undefined ? { reason: event.reason } : {}),
            resolvedAt: at,
          },
        });
      };
      chain = chain
        .then(() => (options.enqueue ? options.enqueue(event.threadId, write) : write()))
        .then(() => undefined)
        .catch(() => undefined);
    } catch {
      // info 记录失败不影响审批决策
    }
  };
  setToolApprovalRecordObserver(observer);
  return {
    dispose: () => setToolApprovalRecordObserver(null),
    flush: () => chain,
  };
}
