/**
 * speculativeReadHost — 本地读推测执行宿主
 *
 * 授权：仅放行白名单内的本地文件读（工作区主根 + 本轮额外只读根）。
 * 证据链：执行前捕获快照（realpath 归一、非符号链接、大小上限、前后 stat 一致、sha256 摘要），
 * 认领提交前重新捕获并比对摘要——内容漂移即拒绝提交并回退常规执行。
 * 提交：快照复核通过后才补登"已见当前版本"（暂存期读路径已跳过登记）。
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { markFileSeen } from './ideReadFileCache';
import { isPathAllowedRead } from './workspaceToolsCore';
import type {
  SpeculativeCandidateContext,
  SpeculativeOperationHost,
  SpeculativeReadEvidence,
} from './speculativeExecutionCore';

/** 快照大小上限（超过不推测：避免无谓 IO 与大缓冲） */
export const SPECULATIVE_READ_SNAPSHOT_MAX_BYTES = 4 * 1024 * 1024;

/** 宿主构造入参 */
export interface SpeculativeReadHostOptions {
  workspaceRoot: string;
  extraReadableRoots?: string[];
}

/** 稳定快照读取结果 */
interface StableSnapshot {
  resource: string;
  snapshotDigest: string;
  mtimeMs: number;
  size: number;
}

/** 计算字节摘要（sha256 hex） */
function digestBytes(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * 读取稳定快照：符号链接拒绝 → realpath 归一 → 文件 + 大小上限 → 前后 stat 一致 → 摘要
 * @param absPath 目标绝对路径
 * @returns 快照信息或 undefined（不稳定/不满足形态）
 */
async function readStableSnapshot(absPath: string): Promise<StableSnapshot | undefined> {
  try {
    const linkStat = await fs.lstat(absPath);
    if (linkStat.isSymbolicLink()) {
      return undefined;
    }
    const resource = await fs.realpath(absPath);
    const before = await fs.stat(resource);
    if (!before.isFile() || before.size > SPECULATIVE_READ_SNAPSHOT_MAX_BYTES) {
      return undefined;
    }
    const bytes = await fs.readFile(resource);
    const after = await fs.stat(resource);
    if (after.mtimeMs !== before.mtimeMs || after.size !== before.size) {
      return undefined;
    }
    return {
      resource,
      snapshotDigest: digestBytes(bytes),
      mtimeMs: before.mtimeMs,
      size: before.size,
    };
  } catch {
    return undefined;
  }
}

/**
 * 创建本地读推测宿主
 * @param options 工作区根与额外只读根
 * @returns 推测执行宿主（授权/证据/复核/提交）
 */
export function createSpeculativeReadHost(
  options: SpeculativeReadHostOptions,
): SpeculativeOperationHost {
  const { workspaceRoot, extraReadableRoots } = options;
  return {
    authorize: (context: SpeculativeCandidateContext): boolean => {
      // info 推测面仅放行本地读：每个资源均须在只读白名单内（词法判定）
      return context.operations.every(
        (operation) =>
          operation.access === 'read' &&
          isPathAllowedRead(operation.path, workspaceRoot, extraReadableRoots),
      );
    },
    captureEvidence: async (
      context: SpeculativeCandidateContext,
      signal: AbortSignal,
    ): Promise<SpeculativeReadEvidence | undefined> => {
      const target = context.operations[0]?.path;
      if (!target || signal.aborted) {
        return undefined;
      }
      const snapshot = await readStableSnapshot(target);
      if (!snapshot || !isPathAllowedRead(snapshot.resource, workspaceRoot, extraReadableRoots)) {
        return undefined;
      }
      if (signal.aborted) {
        return undefined;
      }
      return { kind: 'local_read', ...snapshot };
    },
    validate: async (
      _context: SpeculativeCandidateContext,
      evidence: SpeculativeReadEvidence | undefined,
    ): Promise<boolean> => {
      if (!evidence) {
        return false;
      }
      const fresh = await readStableSnapshot(evidence.resource);
      return (
        fresh !== undefined &&
        fresh.resource === evidence.resource &&
        fresh.snapshotDigest === evidence.snapshotDigest
      );
    },
    commit: (
      context: SpeculativeCandidateContext,
      evidence: SpeculativeReadEvidence | undefined,
    ): boolean => {
      // info 提交时刻才补登 seen（暂存期读路径已跳过；丢弃则保持未读，编辑门随后引导重读）；
      // info 词法路径与 realpath 双登：编辑门按词法路径校验，大小写/链接归一差异下不漏判
      if (evidence) {
        const fingerprint = { mtimeMs: evidence.mtimeMs, size: evidence.size };
        const lexicalPath = context.operations[0]?.path;
        if (lexicalPath) {
          markFileSeen(lexicalPath, fingerprint);
        }
        markFileSeen(evidence.resource, fingerprint);
      }
      return true;
    },
  };
}
