import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { KnowledgeLockManager } from '../../KnowledgeLockManager';
import type { AIKnowledgeItem } from '../../../../nodeServer/types/ai/knowledgeType';
import { catalogToolDesc } from './catalogToolDesc';

/** kb__search / kb__grep 工具描述（目录覆盖优先） */
const KB_SEARCH_DESC = '语义搜索知识库内容，支持混合/向量/关键词三种模式';
const KB_GREP_DESC = '在知识库中按关键词或正则表达式搜索匹配的知识项';

// info 搜索结果项类型
interface KbSearchResultItem {
  title: string;
  content: string;
  score: number;
  source: string;
  /** 知识库 ID */
  baseId: number;
  /** 知识项 ID */
  itemId: string;
}

// info 搜索成功输出类型
interface KbSearchSuccessOutput {
  results: KbSearchResultItem[];
}

// info 搜索错误输出类型
interface KbSearchErrorOutput {
  error: string;
}

// info grep 搜索成功输出类型
interface KbGrepSuccessOutput {
  results: Array<{
    itemId: string;
    name: string;
    path: string;
    status: string;
    matchField: 'name' | 'path' | 'both';
    matchPositions?: Array<{ start: number; end: number }>;
  }>;
  totalMatches: number;
}

// info 创建 kb__search 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbSearchToolEntry(): ToolEntry {
  // info 定义搜索参数 schema
  const searchSchema = z.object({
    knowledgeBaseId: z.number().int().describe('知识库ID'),
    query: z.string().min(2).max(500).describe('搜索查询语句，自然语言描述'),
    mode: z
      .enum(['hybrid', 'vector', 'keyword'])
      .default('hybrid')
      .describe('搜索模式：混合/向量/关键词'),
    documentCount: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(5)
      .describe('返回结果数，默认5'),
  });

  return {
    name: 'kb__search',
    namespace: 'kb',
    description: catalogToolDesc('tool.kbSearch', KB_SEARCH_DESC),
    defer: 'auto',
    applies: (scope) =>
      scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: KB_SEARCH_DESC,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: searchSchema as any,
      execute: async (input: {
        knowledgeBaseId: number;
        query: string;
        mode: 'hybrid' | 'vector' | 'keyword';
        documentCount: number;
      }): Promise<string> => {
        try {
          const { knowledgeBaseId, query, documentCount } = input;

          // info 在 per-base 锁保护下执行搜索，同一知识库的搜索请求串行执行
          return await KnowledgeLockManager.getInstance().runExclusive(
            knowledgeBaseId,
            async () => {
              // info 获取知识库详情
              const base =
                await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
              if (!base) {
                return JSON.stringify({
                  error: `未找到ID为 ${knowledgeBaseId} 的知识库`,
                });
              }

              // info 生成查询向量（向量/混合模式需要）
              let queryVector: number[] | undefined;
              const supportsVector =
                base.searchMode === 'hybrid' || base.searchMode === 'vector';

              if (supportsVector && base.embeddingModelId) {
                queryVector =
                  (await EmbeddingService.generateEmbedding(
                    base.embeddingModelId,
                    query,
                  )) ?? undefined;
              }

              // info 调用搜索服务
              const searchResults = await KnowledgeSearchService.search({
                query,
                knowledgeBaseId,
                queryVector,
                topK: documentCount,
              });

              // info 转换为输出格式
              const results: KbSearchResultItem[] = searchResults.map((r) => ({
                title: r.itemName,
                content: r.content,
                score: r.score,
                source: r.itemPath,
                baseId: r.baseId,
                itemId: r.itemId,
              }));

              aiLogger.info(
                `[kb__search] 搜索成功: kbId=${knowledgeBaseId}, query="${query}", results=${results.length}`,
              );

              const output: KbSearchSuccessOutput = { results };
              return JSON.stringify(output);
            },
          );
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(`[kb__search] 搜索失败: ${errorMsg}`);

          const output: KbSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}

// info 辅助函数：在字符串中查找所有匹配项的位置
// info 返回匹配起始和结束索引数组
function findMatchPositions(
  text: string,
  pattern: string,
  isRegex: boolean,
  caseSensitive: boolean,
): Array<{ start: number; end: number }> {
  const positions: Array<{ start: number; end: number }> = [];

  if (isRegex) {
    // info 正则模式：使用 matchAll 查找所有匹配
    const flags = caseSensitive ? 'g' : 'gi';
    const regex = new RegExp(pattern, flags);
    for (const match of text.matchAll(regex)) {
      if (match.index !== undefined) {
        positions.push({
          start: match.index,
          end: match.index + match[0].length,
        });
      }
    }
  } else {
    // info 普通关键字模式：使用 indexOf 循环查找
    const searchText = caseSensitive ? text : text.toLowerCase();
    const searchPattern = caseSensitive ? pattern : pattern.toLowerCase();
    let startIndex = 0;
    while (startIndex < searchText.length) {
      const foundIndex = searchText.indexOf(searchPattern, startIndex);
      if (foundIndex === -1) break;
      positions.push({
        start: foundIndex,
        end: foundIndex + searchPattern.length,
      });
      startIndex = foundIndex + 1;
    }
  }

  return positions;
}

// info 辅助函数：判断字符串是否匹配模式
function isMatch(
  text: string,
  pattern: string,
  isRegex: boolean,
  caseSensitive: boolean,
): boolean {
  if (isRegex) {
    const flags = caseSensitive ? '' : 'i';
    return new RegExp(pattern, flags).test(text);
  }
  // info 普通关键字模式
  if (caseSensitive) {
    return text.includes(pattern);
  }
  return text.toLowerCase().includes(pattern.toLowerCase());
}

// info 创建 kb__grep 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbGrepToolEntry(): ToolEntry {
  // info 定义 grep 搜索参数 schema
  const grepSchema = z.object({
    knowledgeBaseId: z.number().int().describe('知识库ID'),
    pattern: z.string().min(1).max(200).describe('搜索关键词或正则表达式'),
    isRegex: z.boolean().default(false).describe('是否启用正则匹配'),
    caseSensitive: z.boolean().default(false).describe('是否区分大小写'),
    maxResults: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe('最大返回结果数，默认20'),
  });

  return {
    name: 'kb__grep',
    namespace: 'kb',
    description: catalogToolDesc('tool.kbGrep', KB_GREP_DESC),
    defer: 'auto',
    applies: (scope) =>
      scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: KB_GREP_DESC,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: grepSchema as any,
      execute: async (input: {
        knowledgeBaseId: number;
        pattern: string;
        isRegex: boolean;
        caseSensitive: boolean;
        maxResults: number;
      }): Promise<string> => {
        try {
          const {
            knowledgeBaseId,
            pattern,
            isRegex,
            caseSensitive,
            maxResults,
          } = input;

          // info 如果启用正则模式，先验证正则表达式合法性
          if (isRegex) {
            try {
              new RegExp(pattern);
            } catch (regexError) {
              const errorMsg = `无效的正则表达式: "${pattern}"，${regexError instanceof Error ? regexError.message : String(regexError)}`;
              aiLogger.error(`[kb__grep] ${errorMsg}`);
              return JSON.stringify({ error: errorMsg });
            }
          }

          // info 在 per-base 锁保护下执行搜索，同一知识库的搜索请求串行执行
          return await KnowledgeLockManager.getInstance().runExclusive(
            knowledgeBaseId,
            async () => {
              // info 获取知识库详情
              const base =
                await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
              if (!base) {
                return JSON.stringify({
                  error: `未找到ID为 ${knowledgeBaseId} 的知识库`,
                });
              }

              // info 获取该知识库的所有知识项
              const items: AIKnowledgeItem[] =
                await AIKnowledgeStore.getItemsByBaseId(knowledgeBaseId);

              // info 遍历所有知识项，按 pattern 匹配 name 和 path 字段
              const matchedResults: Array<{
                itemId: string;
                name: string;
                path: string;
                status: string;
                matchField: 'name' | 'path' | 'both';
                matchPositions?: Array<{ start: number; end: number }>;
              }> = [];

              for (const item of items) {
                // info 检查是否匹配 name 字段
                const nameMatched = isMatch(
                  item.name,
                  pattern,
                  isRegex,
                  caseSensitive,
                );
                // info 检查是否匹配 path 字段
                const pathMatched = isMatch(
                  item.path,
                  pattern,
                  isRegex,
                  caseSensitive,
                );

                // info 如果任一字段匹配，则记录结果
                if (nameMatched || pathMatched) {
                  const matchField: 'name' | 'path' | 'both' =
                    nameMatched && pathMatched
                      ? 'both'
                      : nameMatched
                        ? 'name'
                        : 'path';

                  // info 计算匹配位置信息
                  let matchPositions: Array<{ start: number; end: number }> =
                    [];
                  if (nameMatched) {
                    matchPositions = matchPositions.concat(
                      findMatchPositions(
                        item.name,
                        pattern,
                        isRegex,
                        caseSensitive,
                      ),
                    );
                  }
                  if (pathMatched) {
                    matchPositions = matchPositions.concat(
                      findMatchPositions(
                        item.path,
                        pattern,
                        isRegex,
                        caseSensitive,
                      ),
                    );
                  }

                  matchedResults.push({
                    itemId: item.id,
                    name: item.name,
                    path: item.path,
                    status: item.status,
                    matchField,
                    matchPositions:
                      matchPositions.length > 0 ? matchPositions : undefined,
                  });

                  // info 达到最大结果数时停止遍历
                  if (matchedResults.length >= maxResults) {
                    break;
                  }
                }
              }

              aiLogger.info(
                `[kb__grep] 搜索成功: kbId=${knowledgeBaseId}, pattern="${pattern}", matched=${matchedResults.length}`,
              );

              const output: KbGrepSuccessOutput = {
                results: matchedResults,
                totalMatches: matchedResults.length,
              };
              return JSON.stringify(output);
            },
          );
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(`[kb__grep] 搜索失败: ${errorMsg}`);

          return JSON.stringify({ error: errorMsg });
        }
      },
    }),
  };
}
