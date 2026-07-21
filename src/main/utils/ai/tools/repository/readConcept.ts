import * as z from 'zod';
import { KnowledgeSearchService } from './KnowledgeSearchService';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 读取概念参数类型
type ReadConceptParams = {
  baseId: number;
  conceptId: string;
  offset?: number;
  limit?: number;
};

// info 读取概念参数 Schema
const parameters = z.object({
  baseId: z.number().describe('知识库ID（从 listKnowledgeItems 结果中获取）'),
  conceptId: z.string().describe('概念ID，对应知识库中的相对路径（relative_path）'),
  offset: z.number().min(0).describe('读取偏移量（行数），默认 0。').optional(),
  limit: z.number().min(1).max(2000).describe('读取行数，默认 500。').optional(),
});

// info 读取概念（知识项）完整内容工具
export const readConcept: AnyAgentTool<ReadConceptParams> = {
  name: 'readConcept',
  description:
    '读取指定知识库中特定概念的完整内容，支持分页读取。' +
    'conceptId 为知识库中的相对路径（relative_path），从索引数据中获取。' +
    '读取完成后，必须根据文档内容回答用户的问题或对文档内容进行总结。',
  parameters,
  execute: async (params: ReadConceptParams) => {
    const { baseId, conceptId, offset = 0, limit = 500 } = params;

    try {
      const result = await KnowledgeSearchService.readConcept(baseId, conceptId, offset, limit);

      return JSON.stringify({
        baseId,
        conceptId,
        content: result.content,
        totalLines: result.totalLines,
        offset: result.offset,
        limit: result.limit,
      });
    } catch (error) {
      return JSON.stringify({ error: `读取概念失败: ${String(error)}` });
    }
  },
};