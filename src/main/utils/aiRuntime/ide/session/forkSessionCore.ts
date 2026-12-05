/**
 * fork 会话核心：把来源会话按分支锚点复制为独立新会话。
 *
 * 职责：
 * - 纯规划：定位分支锚点，回溯 root → 锚点的 entry 链（父指针原样保留）；
 * - 新会话元数据：新会话 id 不复用来源 id，header 记录来源会话与锚点；
 * - 落盘与回退：写新会话文件失败时清理半成品并返回明确错误，来源会话只读不受影响。
 */

import * as fs from 'node:fs/promises';

import { invalidateSessionEntriesCache, writeSessionFile, type SessionHeaderMeta, type SessionSpend } from './sessionJsonlCore';
import type { SessionEntry } from './sessionEntriesCore';

// info 回溯父链的最大深度（防御损坏数据造成的环）
const MAX_ANCHOR_WALK = 4096;

// info fork 来源元数据：父会话 id + 分支锚点 entry id
export interface ForkSessionOrigin {
  // info 来源会话 id（父指针）
  sessionId: string;
  // info 来源会话中保留的最后一条 entry id（分支锚点）
  entryId: string;
  // info 分叉时间（毫秒）
  forkedAt: number;
}

// info 来源会话形状（fork 时读取的元数据）
export interface ForkSessionSource {
  // info 来源线程 id
  threadId: string;
  // info 会话工作区键（决定新会话文件目录）
  workspaceKey: string;
  // info 会话标题（新会话沿用）
  title: string;
}

// info 规划入参
export interface PlanForkSessionInput {
  // info 来源会话元数据
  source: ForkSessionSource;
  // info 来源会话 entry 全集
  entries: readonly SessionEntry[];
  // info 分支锚点消息 entry id
  targetEntryId: string;
  // info 新会话 id 生成器（测试可注入）
  mintSessionId: () => string;
  // info 时间基准注入（测试可注入）
  now: () => number;
  // info 分叉时父会话花费基线（可选；缺省表示无基线，旧 fork 零漂移）
  forkBaseline?: SessionSpend;
}

// info fork 规划结果
export interface ForkSessionPlan {
  // info 新会话 id（必与来源会话不同）
  sessionId: string;
  // info 会话工作区键
  workspaceKey: string;
  // info 会话标题
  title: string;
  // info 新会话创建时间
  createdAt: number;
  // info 分支锚点 entry id（新会话末条）
  anchorEntryId: string;
  // info 来源元数据
  origin: ForkSessionOrigin;
  // info 继承前缀的最后一条 entry id（父会话统计去重用）
  inheritedThroughEntryId?: string;
  // info 分叉时父会话花费基线（可选；缺省表示无基线）
  forkBaseline?: SessionSpend;
  // info 复制到新会话的 entry（root → 锚点，父指针原样保留）
  entries: SessionEntry[];
}

// info 规划失败结果
export interface ForkSessionPlanFailure {
  // info 失败标记
  ok: false;
  // info 失败原因码
  error: string;
}

// info 规划成功结果
export interface ForkSessionPlanSuccess {
  // info 成功标记
  ok: true;
  // info 规划结果
  plan: ForkSessionPlan;
}

// info 新会话落盘入参
export interface ForkSessionWriteInput {
  // info 新会话文件路径
  file: string;
  // info 新会话 header 元数据
  header: SessionHeaderMeta;
  // info 新会话 entry
  entries: readonly SessionEntry[];
}

// info 落盘依赖（失败回退测试可注入）
export interface ForkSessionIo {
  // info 写新会话文件
  write: (input: ForkSessionWriteInput) => Promise<void>;
  // info 清理半成品文件
  remove: (file: string) => Promise<void>;
}

// info 默认落盘依赖：规范化写 + 删除并失效缓存
const DEFAULT_IO: ForkSessionIo = {
  write: async (input) => {
    await writeSessionFile(input.file, input.header, input.entries);
  },
  remove: async (file) => {
    await fs.rm(file, { force: true });
    invalidateSessionEntriesCache(file);
  },
};

/**
 * 复制 entry 时清掉 activeLeafId：该字段只对来源分支有效，带入新会话会让 leaf 推断漂移。
 * @param entry 来源 entry
 * @returns 可独立落盘的 entry 副本
 */
function copyEntryForFork(entry: SessionEntry): SessionEntry {
  if (entry.kind !== 'model_usage' || entry.activeLeafId === undefined) {
    return { ...entry };
  }
  const copy = { ...entry };
  delete copy.activeLeafId;
  return copy;
}

/**
 * 判定锚点 entry 是否为可展示消息（与既有 fork 契约一致：用户可见消息才可分叉）。
 * @param entry 候选 entry
 * @returns 是否允许作为 fork 锚点
 */
function isForkableEntry(entry: SessionEntry): boolean {
  return entry.kind === 'message' || entry.kind === 'custom_message';
}

/**
 * 规划 fork：定位锚点并回溯 root → 锚点 entry 链。
 * @param input 规划入参
 * @returns 规划结果或明确失败原因
 */
export function planForkSession(
  input: PlanForkSessionInput,
): ForkSessionPlanSuccess | ForkSessionPlanFailure {
  const byId = new Map<string, SessionEntry>();
  for (const entry of input.entries) {
    byId.set(entry.id, entry);
  }
  const target = byId.get(input.targetEntryId);
  if (!target) {
    return { ok: false, error: 'fork-target-not-found' };
  }
  if (!isForkableEntry(target)) {
    return { ok: false, error: 'fork-target-not-message' };
  }
  // info 锚点回溯：从目标 entry 沿 parentId 走到根，父链断裂/成环即失败，不静默降级
  const chain: SessionEntry[] = [];
  const seen = new Set<string>();
  let cursor: SessionEntry | undefined = target;
  while (cursor) {
    if (seen.has(cursor.id) || chain.length >= MAX_ANCHOR_WALK) {
      return { ok: false, error: 'fork-anchor-cycle' };
    }
    seen.add(cursor.id);
    chain.push(cursor);
    const parentId = cursor.parentId ?? null;
    if (!parentId) {
      break;
    }
    const parent = byId.get(parentId);
    if (!parent) {
      return { ok: false, error: 'fork-anchor-broken' };
    }
    cursor = parent;
  }
  const sessionId = input.mintSessionId();
  if (!sessionId || sessionId === input.source.threadId) {
    return { ok: false, error: 'fork-session-id-invalid' };
  }
  const forkedAt = input.now();
  return {
    ok: true,
    plan: {
      sessionId,
      workspaceKey: input.source.workspaceKey,
      title: input.source.title,
      createdAt: forkedAt,
      anchorEntryId: target.id,
      origin: { sessionId: input.source.threadId, entryId: target.id, forkedAt },
      // info 继承前缀止于锚点，供统计按父前缀去重
      inheritedThroughEntryId: target.id,
      ...(input.forkBaseline ? { forkBaseline: input.forkBaseline } : {}),
      // info 回溯得到的是锚点 → 根，翻转成 root → 锚点，父指针保持原值
      entries: chain.reverse().map(copyEntryForFork),
    },
  };
}

/**
 * 落盘 fork 新会话：失败时清理半成品并返回明确错误，不触碰来源会话。
 * @param input 新会话文件路径、规划结果与可选落盘依赖
 * @returns 成功或失败结果
 */
export async function createForkSession(input: {
  // info 新会话文件路径
  filePath: string;
  // info fork 规划结果
  plan: ForkSessionPlan;
  // info 落盘依赖覆盖（测试注入失败写）
  io?: Partial<ForkSessionIo>;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const io: ForkSessionIo = { ...DEFAULT_IO, ...input.io };
  const header: SessionHeaderMeta = {
    threadId: input.plan.sessionId,
    workspaceKey: input.plan.workspaceKey,
    title: input.plan.title,
    createdAt: input.plan.createdAt,
    forkedFrom: { sessionId: input.plan.origin.sessionId, entryId: input.plan.origin.entryId },
    ...(input.plan.inheritedThroughEntryId
      ? { inheritedThroughEntryId: input.plan.inheritedThroughEntryId }
      : {}),
    ...(input.plan.forkBaseline ? { forkBaseline: input.plan.forkBaseline } : {}),
  };
  try {
    await io.write({ file: input.filePath, header, entries: input.plan.entries });
    return { ok: true };
  } catch (error) {
    // info 写失败回退：删除半成品文件并失效缓存，来源会话从未写入
    await io.remove(input.filePath).catch(() => undefined);
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `fork-write-failed: ${reason}` };
  }
}
