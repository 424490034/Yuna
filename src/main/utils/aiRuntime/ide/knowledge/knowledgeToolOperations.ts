/**
 * knowledgeToolOperations — knowledge 工具内部操作集合装配
 *
 * 负责构建本轮可召回挂载解析闭包并注册 5 个只读操作（base_search/search/grep/tree/read）。
 */
import type { EffectiveKnowledgeMount } from './knowledgeMountCore';
import { resolveKnowledgeToolMounts } from './knowledgeToolMounts';
import type { KnowledgeOperation, KnowledgeToolContext } from './knowledgeToolTypes';
import {
  createKnowledgeBaseSearchOp,
  createKnowledgeSearchOp,
} from './knowledgeToolSearchOps';
import {
  createKnowledgeGrepOp,
  createKnowledgeReadOp,
  createKnowledgeTreeOp,
} from './knowledgeToolContentOps';

// info 内部操作集合类型（有序 Map 便于 list 输出）
export type KnowledgeOperationMap = Map<string, KnowledgeOperation>;

/**
 * 创建本轮 knowledge 内部操作集合
 * @param context 当前工具上下文（线程/工作区）
 * @returns 操作 Map（按固定顺序：检索发现 → 检索 → 精确匹配 → 目录 → 读取）
 */
export function createKnowledgeOperations(context: KnowledgeToolContext): KnowledgeOperationMap {
  // info 本轮挂载解析闭包（各操作共享，实时解析）
  const getMounts = async (): Promise<EffectiveKnowledgeMount[]> =>
    resolveKnowledgeToolMounts(context);
  const deps = { getMounts, context };
  const operations: KnowledgeOperation[] = [
    createKnowledgeBaseSearchOp(deps),
    createKnowledgeSearchOp(deps),
    createKnowledgeGrepOp(deps),
    createKnowledgeTreeOp(deps),
    createKnowledgeReadOp(deps),
  ];
  // info Map 保持插入顺序，list 输出顺序稳定
  return new Map(operations.map((operation) => [operation.name, operation]));
}
