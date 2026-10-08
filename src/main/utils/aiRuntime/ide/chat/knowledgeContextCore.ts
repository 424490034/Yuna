// info IDE 知识库上下文段构建（system 提示注入）
// info 独立成 Core 文件：纯数据拼装、无 Electron/会话依赖，便于单测

import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';

/**
 * 构建已选知识库上下文段（注入 system 提示）
 *
 * 作用：模型无需先调 kb__list 反查 ID 即可直接调用 kb__search / kb__read；
 * 单个知识库查询失败不影响整体，全部查不到时零注入。
 * @param knowledgeBaseIds 渲染层选中的知识库 id 列表
 */
export async function buildKnowledgeBaseSection(
  knowledgeBaseIds?: number[],
): Promise<string> {
  if (!knowledgeBaseIds || knowledgeBaseIds.length === 0) {
    return '';
  }
  const lines: string[] = [];
  for (const id of knowledgeBaseIds) {
    try {
      const base = await AIKnowledgeStore.getKnowledgeDetail(id);
      if (base) {
        const desc = base.description?.trim();
        lines.push(`- ${base.name}（ID: ${id}${desc ? `，${desc}` : ''}）`);
      }
    } catch {
      // info 单个知识库查询失败不影响整体
    }
  }
  if (lines.length === 0) {
    return '';
  }
  return (
    '【已选知识库】\n' +
    `${lines.join('\n')}\n` +
    '需要这些知识库的资料时，直接用上述 ID 调用 kb__search 做语义检索；' +
    '拿到 itemId 后用 kb__read 分页读取正文，用 kb__tree 查看目录组织结构。'
  );
}

/**
 * 构建已选知识库文档上下文段（注入 system 提示）
 *
 * 作用：模型无需先调 kb__search 定位文档即可直接用 itemId 调 kb__read 读取正文；
 * 单个文档查询失败不影响整体，全部查不到时零注入。
 * @param knowledgeItemIds 渲染层选中的知识库文档项 id 列表
 */
export async function buildKnowledgeDocumentSection(
  knowledgeItemIds?: string[],
): Promise<string> {
  if (!knowledgeItemIds || knowledgeItemIds.length === 0) {
    return '';
  }
  const lines: string[] = [];
  for (const itemId of knowledgeItemIds) {
    try {
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (item) {
        lines.push(
          `- ${item.name}（itemId: ${itemId}，所属知识库 ID: ${item.baseId}）`,
        );
      }
    } catch {
      // info 单个文档查询失败不影响整体
    }
  }
  if (lines.length === 0) {
    return '';
  }
  return (
    '【已选知识库文档】\n' +
    `${lines.join('\n')}\n` +
    '需要这些文档的内容时，直接用上述 itemId 调用 kb__read 分页读取正文。'
  );
}
