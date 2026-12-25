// info IDE 知识库上下文段构建（轮次上下文注入末条 user）
// info 独立成 Core 文件：纯数据拼装、无 Electron/会话依赖，便于单测

import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { getKnowledgeHandleCodec } from '../knowledge/knowledgeHandleCodec';

/**
 * 构建已选知识库上下文段（注入末条 user 轮次上下文）
 *
 * 作用：模型无需先调 knowledge_base_search 反查 ID 即可直接执行 knowledge_search / knowledge_read；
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
    '需要这些知识库的资料时，用 knowledge 工具执行操作 knowledge_search（query 为检索需求，base 为上述 ID 或名称）；' +
    '拿到 handle 后用 knowledge_read 分页读取正文，用 knowledge_tree 查看目录组织结构，用 knowledge_grep 按名称/路径定位文档。'
  );
}

/**
 * 构建已选知识库文档上下文段（注入末条 user 轮次上下文）
 *
 * 作用：模型无需先调 knowledge_search 定位文档即可直接用签名 handle 执行 knowledge_read 读取正文；
 * 单个文档查询失败不影响整体，全部查不到时零注入。
 * @param knowledgeItemIds 渲染层选中的知识库文档项 id 列表
 * @param threadId 当前会话 ID（用于签发会话绑定句柄；缺省时不注入句柄）
 */
export async function buildKnowledgeDocumentSection(
  knowledgeItemIds?: string[],
  threadId?: string,
): Promise<string> {
  if (!knowledgeItemIds || knowledgeItemIds.length === 0) {
    return '';
  }
  const lines: string[] = [];
  for (const itemId of knowledgeItemIds) {
    try {
      const item = await AIKnowledgeStore.getItemById(itemId);
      if (item) {
        // info 有会话上下文时签发本轮可直接读取的句柄
        const handle =
          threadId && item.baseId
            ? getKnowledgeHandleCodec().sign(threadId, item.baseId, itemId)
            : '';
        lines.push(
          `- ${item.name}（itemId: ${itemId}，所属知识库 ID: ${item.baseId}${handle ? `，handle: ${handle}` : ''}）`,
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
    '需要这些文档的内容时，用 knowledge 工具执行操作 knowledge_read（arguments 传入上述 handle）分页读取正文。'
  );
}
