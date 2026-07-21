import * as z from 'zod';
import { KnowledgeSearchService } from './KnowledgeSearchService';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 搜索概念参数类型
type GrepConceptParams = {
  baseId: number;
  conceptId: string;
  pattern: string;
};

// info 搜索概念参数 Schema
const parameters = z.object({
  baseId: z.number().describe('知识库ID（从 listKnowledgeItems 结果中获取）'),
  conceptId: z.string().describe('概念ID，对应知识库中的相对路径（relative_path），用于定位具体材料'),
  pattern: z.string().describe('正则表达式搜索模式，用于在概念内容中匹配文本'),
});

// info 在概念内容中执行正则搜索工具
export const grepConcept: AnyAgentTool<GrepConceptParams> = {
  name: 'grepConcept',
  description:
    '在指定知识库中按正则表达式搜索概念内容。' +
    '返回匹配的行及其行号，最多返回 200 条匹配结果。' +
    '当需要在已找到的概念中精确匹配特定模式时使用此工具。',
  parameters,
  execute: async (params: GrepConceptParams) => {
    const { baseId, conceptId, pattern } = params;

    try {
      // info 先通过 readConcept 获取材料内容，然后在内存中按行正则匹配
      const conceptResult = await KnowledgeSearchService.readConcept(baseId, conceptId, 0, 999999);
      if (!conceptResult.content) {
        return JSON.stringify({ matches: [] });
      }

      const lines = conceptResult.content.split(/\r?\n/);
      const matches: Array<{ line: string; lineNumber: number; content: string }> = [];
      const regex = new RegExp(pattern, 'gi');

      for (let i = 0; i < lines.length; i++) {
        regex.lastIndex = 0;
        if (regex.test(lines[i])) {
          const lineContent = lines[i];
          const line =
            lineContent.length > 2000
              ? lineContent.substring(0, 2000) + '...'
              : lineContent;
          matches.push({ line, lineNumber: i + 1, content: lineContent });
          if (matches.length >= 200) break;
        }
      }

      return JSON.stringify({
        baseId,
        conceptId,
        pattern,
        matches,
      });
    } catch (error) {
      return JSON.stringify({ error: `搜索概念失败: ${String(error)}` });
    }
  },
};