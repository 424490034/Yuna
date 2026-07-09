import * as z from 'zod';
import * as fs from 'fs';
import * as path from 'path';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 读取知识项参数类型
type ReadKnowledgeItemParams = {
  itemId: string;
  offset?: number;
  limit?: number;
};

// info 读取知识项参数 Schema
const parameters = z.object({
  itemId: z.string().describe('知识项ID（从 searchKnowledge 结果中获取）'),
  offset: z.number().min(0).describe('读取偏移量（行数），默认 0。').optional(),
  limit: z.number().min(1).max(2000).describe('读取行数，默认 500。').optional(),
});

// info 读取知识项完整内容工具
export const readKnowledgeItem: AnyAgentTool<ReadKnowledgeItemParams> = {
  name: 'readKnowledgeItem',
  description:
    '读取指定知识项的完整内容，支持分页读取。知识项ID从 searchKnowledge 结果中获取。'
    + '读取完成后，必须根据文档内容回答用户的问题或对文档内容进行总结。',
  parameters,
  execute: async (params: ReadKnowledgeItemParams) => {
    const { itemId, offset = 0, limit = 500 } = params;

    try {
      // info 查找知识项
      const item = await AIKnowledgeStore.getItemById(itemId);

      if (!item) {
        return JSON.stringify({ error: '知识项不存在' });
      }

      // info 获取关联的知识库
      const base = await AIKnowledgeStore.getKnowledgeDetail(item.baseId);

      if (!base) {
        return JSON.stringify({ error: '关联知识库不存在' });
      }

      // info 构造完整路径
      const fullPath = path.join(base.rootPath, item.path);

      // info 安全检查
      const normalizedFullPath = path.normalize(fullPath);
      const normalizedRoot = path.normalize(base.rootPath);

      if (!normalizedFullPath.startsWith(normalizedRoot)) {
        return JSON.stringify({ error: `非法路径访问: ${item.path}` });
      }

      if (!fs.existsSync(normalizedFullPath)) {
        return JSON.stringify({ error: `文件不存在: ${normalizedFullPath}` });
      }

      // info 读取文件内容
      const rawContent = fs.readFileSync(normalizedFullPath, 'utf-8');
      const lines = rawContent.split(/\r?\n/);
      const totalLines = lines.length;

      // info 按偏移量和限制获取行
      const start = Math.min(offset, totalLines);
      const end = Math.min(start + limit, totalLines);
      const content = lines.slice(start, end).join('\n');

      return JSON.stringify({
        itemId: item.id,
        itemName: item.name,
        itemPath: item.path,
        fullPath: normalizedFullPath,
        content,
        totalLines,
        offset: start,
        limit: end - start,
      });
    } catch (error) {
      return JSON.stringify({ error: `读取知识项失败: ${String(error)}` });
    }
  },
};