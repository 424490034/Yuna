/**
 * legacyThreadMigrationCore — 历史会话归集纯逻辑（无 electron / 聊天服务依赖，便于单测）
 *
 * 迁移口径：仅把「无工作区归属」或「归属旧默认主目录」的会话移到 yuna-ai/legacy，
 * 真实项目工作区保持原位，避免破坏 IDE 项目会话。
 */

import path from 'node:path';
import { folderIdentityOf } from './workspaceSnapshot';
import { sanitizeSegment } from '../../../aiRuntime/ide/session/sessionStoreCore';
import { isPetChatThreadId } from '../../../petDesktop/petThreadConstants';

/** 迁移涉及的线程最小形状 */
export interface LegacyMigrationThread {
  /** 线程 id */
  id: string;
  /** 线程归属工作区（空=无归属；可能是裸路径或 folder: 身份键） */
  workspaceRoot?: string | null;
}

/** 迁移统计 */
export interface LegacyMigrationResult {
  /** 实际移动的会话文件数 */
  moved: number;
  /** 更新归属的线程数 */
  updated: number;
}

/** 迁移核心入参（便于单测注入） */
export interface LegacyMigrationCoreParams {
  /** 会话 JSONL 存储根（userData/yuna-sessions） */
  sessionRoot: string;
  /** 旧默认工作区根（用户主目录） */
  homeRoot: string;
  /** 归集目标根（yuna-ai/legacy） */
  legacyRoot: string;
  /** 聊天快照（原地修改 threads） */
  snapshot: { threads: LegacyMigrationThread[] };
  /** 文件移动注入（返回是否移动成功） */
  moveFile: (from: string, to: string) => boolean;
}

/** 归一化工作区路径/身份键（去 folder: 前缀、统一分隔符、Windows 忽略大小写） */
function normalizeRoot(value: string): string {
  const raw = value.startsWith('folder:') ? value.slice('folder:'.length) : value;
  const resolved = path.resolve(raw).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** 判定线程是否属于旧默认工作区（无归属或归属用户主目录） */
function isLegacyWorkspaceRoot(value: string | null | undefined, homeRoot: string): boolean {
  if (!value) {
    return true;
  }
  return normalizeRoot(value) === normalizeRoot(homeRoot);
}

/**
 * 执行历史会话归集（纯逻辑核心）
 * @param params 迁移参数
 */
export function migrateLegacyThreadsCore(
  params: LegacyMigrationCoreParams,
): LegacyMigrationResult {
  const { sessionRoot, homeRoot, legacyRoot, snapshot, moveFile } = params;
  /** 归集目标身份键（与 threads:create 的写入口径一致） */
  const legacyKey = folderIdentityOf(legacyRoot);
  let moved = 0;
  let updated = 0;
  for (const thread of snapshot.threads) {
    // info 桌宠专属线程归 yuna-ai/pet，不参与历史会话归集
    if (isPetChatThreadId(thread.id)) {
      continue;
    }
    if (!isLegacyWorkspaceRoot(thread.workspaceRoot, homeRoot)) {
      continue;
    }
    /** 旧工作区键（与 sessionFilePath 的 workspaceKey 同口径） */
    const oldKey = thread.workspaceRoot ?? 'untitled';
    if (oldKey === legacyKey) {
      continue;
    }
    /** 旧会话文件 */
    const from = path.join(sessionRoot, sanitizeSegment(oldKey), `${sanitizeSegment(thread.id)}.jsonl`);
    /** 新会话文件 */
    const to = path.join(sessionRoot, sanitizeSegment(legacyKey), `${sanitizeSegment(thread.id)}.jsonl`);
    if (moveFile(from, to)) {
      moved += 1;
    }
    thread.workspaceRoot = legacyKey;
    updated += 1;
  }
  return { moved, updated };
}
