/**
 * knowledgeWritebackApplyCore — 回写落地共享类型与快照文件/版本辅助
 */
import fs from 'node:fs';
import { aiLogger } from '../../../logger';
import { KnowledgeItemVersionStore } from '../../../nodeServer/store/ai/knowledgeItemVersionStore';
import { jobManager } from '../../../ai/tools/repository/JobManager';
import { resolveItemFilePath } from '../../../ai/tools/repository/KnowledgePathStorage';
import type {
  AIKnowledgeItem,
  AIKnowledgeItemVersion,
  AIKnowledgeModel,
} from '../../../nodeServer/types/ai/knowledgeType';
import { computeContentHash } from './knowledgeWritebackPolicyCore';
import type { NormalizedExtractionCandidate } from './knowledgeWritebackValidateCore';

// info 候选落地来源上下文
export interface WritebackApplyContext {
  /** 来源会话 */
  threadId: string;
  /** 来源助手消息 */
  assistantMessageId: string;
  /** 回写任务 ID（幂等键用） */
  jobId: string;
  /** 候选去重键（幂等键用） */
  dedupeKey: string;
}

// info 落地成功结果
export interface WritebackApplySuccess {
  ok: true;
  /** 实际写入/更新的知识项 ID */
  appliedItemId: string;
  /** 新版本号（create 为 1） */
  version: number;
  /** 是否因重复/幂等跳过写入 */
  skipped?: boolean;
}

// info 携带版本/哈希依据的回写候选（服务层从候选表补全后传入）
export type WritebackApplyCandidate = NormalizedExtractionCandidate & {
  /** 提案依据的版本 */
  baseVersion?: number | null;
  /** 提案依据的正文哈希 */
  baseHash?: string | null;
};

// info 落地失败结果：冲突（转待审核）或普通错误（任务重试）
export type WritebackApplyResult =
  | WritebackApplySuccess
  | { ok: false; conflict: true; reason: string }
  | { ok: false; conflict: false; error: string };

// info note 知识项正文快照信息
export interface NoteSnapshot {
  /** 当前完整正文 */
  content: string;
  /** 当前版本号 */
  version: number;
  /** 正文内容哈希 */
  hash: string;
  /** 快照文件绝对路径 */
  filePath: string;
}

/**
 * 判断知识项是否为 AI note 知识项
 * @param item 知识项
 * @returns 是 note 项返回 true
 */
export function isNoteItem(item: AIKnowledgeItem): boolean {
  return item.type === 'note' && item.source === 'note';
}

/**
 * 原子写入快照文件（临时文件 + rename）
 * @param filePath 目标路径
 * @param content 正文
 */
export function writeFileAtomic(filePath: string, content: string): void {
  const tempPath = `${filePath}.kbwb.tmp`;
  fs.writeFileSync(tempPath, content, 'utf8');
  fs.renameSync(tempPath, filePath);
}

/**
 * 读取 note 知识项正文与当前版本/哈希
 * @param base 知识库
 * @param item 知识项
 * @returns 快照信息
 */
export async function readNoteSnapshot(
  base: AIKnowledgeModel,
  item: AIKnowledgeItem,
): Promise<NoteSnapshot> {
  const resolved = resolveItemFilePath(base, item);
  const content = fs.readFileSync(resolved.fullPath, 'utf8');
  const latest = await KnowledgeItemVersionStore.getLatestItemVersion(item.id);
  return {
    content,
    version: latest?.version ?? 1,
    hash: computeContentHash(content),
    filePath: resolved.fullPath,
  };
}

/**
 * 记录一个知识项版本快照
 * @param params 版本记录字段与来源上下文
 */
export async function recordItemVersion(params: {
  baseId: number;
  itemId: string;
  version: number;
  content: string;
  hash: string;
  changeKind: AIKnowledgeItemVersion['changeKind'];
  context: WritebackApplyContext;
}): Promise<void> {
  await KnowledgeItemVersionStore.createItemVersion({
    id: KnowledgeItemVersionStore.getId(),
    baseId: params.baseId,
    itemId: params.itemId,
    version: params.version,
    content: params.content,
    contentHash: params.hash,
    changeKind: params.changeKind,
    sourceThreadId: params.context.threadId,
    sourceAssistantMessageId: params.context.assistantMessageId,
    createdAt: +new Date(),
  });
}

/**
 * 入队知识项重新索引（失败记日志不阻断写入成功）
 * @param baseId 知识库 ID
 * @param itemId 知识项 ID
 * @param version 新版本号
 */
export async function enqueueReindex(baseId: number, itemId: string, version: number): Promise<void> {
  try {
    await jobManager.enqueueJob(
      'reindex-item',
      baseId,
      itemId,
      `kbwb-reindex-${baseId}-${itemId}-v${version}`,
    );
  } catch (error) {
    aiLogger.warn(`[knowledge-writeback] 入队重索引失败: itemId=${itemId}, error=${String(error)}`);
  }
}
