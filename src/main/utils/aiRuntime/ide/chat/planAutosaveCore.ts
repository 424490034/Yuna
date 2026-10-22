/**
 * planAutosaveCore — 计划自动保存记录纯核心。
 *
 * 只生成保存记录（带版本号、时间戳与内容指纹），不落库：
 * 持久化由调用方按记录内容写入存储，避免核心层耦合具体存储实现。
 */

import { createHash } from 'node:crypto';

import type { PlanPhase, PlanState } from './planStateCore';

/** 快照待办项 */
export interface PlanSnapshotTodo {
  /** 待办 id */
  id?: string;
  /** 待办内容 */
  content: string;
  /** 待办状态 */
  status?: 'pending' | 'completed';
}

/** 计划快照 */
export interface PlanSnapshot {
  /** 计划标题 */
  title: string;
  /** 计划目标 */
  goal: string;
  /** 计划正文 */
  content: string;
  /** 待办清单 */
  todos?: PlanSnapshotTodo[];
}

/** 自动保存记录 */
export interface PlanAutosaveRecord {
  /** 计划 id */
  planId: string;
  /** 版本号（自 1 起递增） */
  version: number;
  /** 保存时的计划阶段 */
  phase: PlanPhase;
  /** 保存时间戳 */
  savedAt: number;
  /** 计划快照 */
  snapshot: PlanSnapshot;
  /** 快照内容指纹 */
  digest: string;
  /** 相对上一版本内容是否变化 */
  changed: boolean;
}

/** 自动保存参数 */
export interface PlanAutosaveOptions {
  /** 上一条自动保存记录（用于推导版本号与比较内容变化） */
  previous?: PlanAutosaveRecord;
  /** 无历史记录时的基准版本号 */
  version?: number;
  /** 保存时间戳 */
  now?: number;
}

/** 计算快照内容指纹：标题、目标、正文与待办共同参与 */
function computeDigest(snapshot: PlanSnapshot): string {
  const payload = JSON.stringify({
    title: snapshot.title ?? '',
    goal: snapshot.goal ?? '',
    content: snapshot.content ?? '',
    todos: (snapshot.todos ?? []).map((todo) => [
      todo.id ?? '',
      todo.content ?? '',
      todo.status ?? 'pending',
    ]),
  });
  return createHash('sha256').update(payload).digest('hex');
}

/** 复制快照，避免调用方后续修改影响已生成的保存记录 */
function copySnapshot(snapshot: PlanSnapshot): PlanSnapshot {
  return {
    title: snapshot.title,
    goal: snapshot.goal,
    content: snapshot.content,
    ...(snapshot.todos ? { todos: snapshot.todos.map((todo) => ({ ...todo })) } : {}),
  };
}

/**
 * 生成计划自动保存记录：
 * 版本号自 1 起递增，同一状态重复保存生成新版本；
 * 内容未变化时 changed=false，但版本号仍递增。
 */
export function createPlanAutosave(
  state: PlanState,
  snapshot: PlanSnapshot,
  options: PlanAutosaveOptions = {},
): PlanAutosaveRecord {
  const digest = computeDigest(snapshot);
  const previous = options.previous;
  const baseVersion = previous?.version ?? options.version ?? 0;
  return {
    planId: state.planId,
    version: baseVersion + 1,
    phase: state.phase,
    savedAt: options.now ?? Date.now(),
    snapshot: copySnapshot(snapshot),
    digest,
    changed: previous ? previous.digest !== digest : true,
  };
}
