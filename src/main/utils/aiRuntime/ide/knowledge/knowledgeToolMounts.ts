/**
 * knowledgeToolMounts — knowledge 操作的本轮挂载范围解析辅助
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { resolveEffectiveMounts } from './knowledgeMountService';
import { selectRecallMounts, type EffectiveKnowledgeMount } from './knowledgeMountCore';
import { getKnowledgeTurnScope } from './knowledgeTurnScope';
import type { KnowledgeToolContext } from './knowledgeToolTypes';

/**
 * 解析本轮可召回的知识库工具范围（持久挂载 + 本轮显式 @ 选库/文档所属库）
 * @param context 当前工具上下文
 * @returns 可召回有效挂载
 */
export async function resolveKnowledgeToolMounts(
  context: KnowledgeToolContext,
): Promise<EffectiveKnowledgeMount[]> {
  // info 本轮显式选择的知识库与文档
  const scope = getKnowledgeTurnScope(context.threadId);
  const explicitBaseIds = [...scope.explicitBaseIds];
  if (scope.explicitItemIds.length > 0) {
    try {
      const items = await AIKnowledgeStore.getItemsByIds(scope.explicitItemIds);
      for (const item of items) {
        if (!explicitBaseIds.includes(item.baseId)) {
          explicitBaseIds.push(item.baseId);
        }
      }
    } catch {
      // info 显式文档查询失败不阻断其它范围
    }
  }
  // info 解析有效挂载后只保留可召回项
  const effective = await resolveEffectiveMounts({
    threadId: context.threadId,
    workspaceRoot: context.workspaceRoot,
    explicitBaseIds,
  });
  return selectRecallMounts(effective);
}

/**
 * 在可召回挂载中按 ID 或精确名称查找目标库
 * @param mounts 可召回挂载
 * @param ref 库 ID 或名称
 * @returns 命中的挂载或 undefined
 */
export function findKnowledgeToolMount(
  mounts: readonly EffectiveKnowledgeMount[],
  ref: string,
): EffectiveKnowledgeMount | undefined {
  const trimmed = ref.trim();
  if (!trimmed) {
    return undefined;
  }
  const folded = trimmed.toLocaleLowerCase('zh-CN');
  return mounts.find(
    (mount) =>
      String(mount.knowledgeBaseId) === trimmed ||
      mount.name.trim().toLocaleLowerCase('zh-CN') === folded,
  );
}
