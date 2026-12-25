/**
 * knowledgeToolSearchOps — knowledge_base_search 与 knowledge_search 操作实现
 */
import { aiLogger } from '../../../logger';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../ai/tools/repository/EmbeddingService';
import { getKnowledgeHandleCodec } from './knowledgeHandleCodec';
import { scoreMountedBases } from './knowledgeRecallCore';
import type { EffectiveKnowledgeMount } from './knowledgeMountCore';
import { findKnowledgeToolMount } from './knowledgeToolMounts';
import {
  errorText,
  jsonText,
  type KnowledgeOperation,
  type KnowledgeToolContext,
} from './knowledgeToolTypes';
import {
  parseBaseRef,
  readOptionalIntArg,
  readStringArg,
  truncateText,
} from './knowledgeToolOpsCore';

// info 操作依赖：按需获取本轮有效挂载
export interface KnowledgeSearchOpDeps {
  /** 获取本轮可召回挂载 */
  getMounts: () => Promise<EffectiveKnowledgeMount[]>;
  /** 当前工具上下文 */
  context: KnowledgeToolContext;
}

/**
 * 创建 knowledge_base_search 操作（元数据匹配，不返回正文）
 * @param deps 操作依赖
 * @returns 操作定义
 */
export function createKnowledgeBaseSearchOp(deps: KnowledgeSearchOpDeps): KnowledgeOperation {
  return {
    name: 'knowledge_base_search',
    summary: 'Match the current information need against mounted knowledge bases by name/description.',
    description:
      'First-stage knowledge discovery. Search only knowledge bases mounted for recall in this session by name and description; returns metadata only, never document content. Call this before knowledge_search when you do not know the exact mounted base id.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'A concise description of the current topic or information need.' },
        limit: { type: 'integer', description: 'Maximum matching knowledge bases, default 5 and maximum 10.' },
      },
      required: ['query'],
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      try {
        // info 参数校验
        const query = readStringArg(args, 'query', 1, 2000);
        const limit = readOptionalIntArg(args, 'limit', 1, 10, 5);
        // info 只匹配本轮可召回挂载元数据
        const mounts = await deps.getMounts();
        if (mounts.length === 0) {
          return jsonText({
            matches: [],
            message: 'No knowledge bases are mounted for recall in this session.',
          });
        }
        const matches = scoreMountedBases(
          query,
          mounts.map((mount) => ({
            knowledgeBaseId: mount.knowledgeBaseId,
            name: mount.name,
            description: mount.description,
          })),
          limit,
        );
        if (matches.length === 0) {
          return jsonText({
            matches: [],
            message: 'No mounted knowledge base matches the query. Continue without knowledge retrieval.',
          });
        }
        return jsonText({
          matches: matches.map((match) => ({
            knowledgeBaseId: match.mount.knowledgeBaseId,
            name: match.mount.name,
            description: truncateText(match.mount.description, 500),
            matchedBy: match.matchedBy,
          })),
          next: 'Call knowledge_search with one exact knowledgeBaseId (or exact name) from matches. Do not search unrelated bases.',
        });
      } catch (error) {
        return errorText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/**
 * 创建 knowledge_search 操作（指定挂载库检索，返回带句柄片段）
 * @param deps 操作依赖
 * @returns 操作定义
 */
export function createKnowledgeSearchOp(deps: KnowledgeSearchOpDeps): KnowledgeOperation {
  return {
    name: 'knowledge_search',
    summary: 'Search one exact mounted knowledge base and return ranked snippets with read handles.',
    description:
      'Second-stage knowledge retrieval. Search one exact knowledge base returned by knowledge_base_search. The base must be mounted for recall in this session (including this turn\'s explicit @ selection). Returns ranked snippets with short session-bound handles; call knowledge_read with that exact handle. Never invent or reconstruct handles.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'What to find; prefer focused words from the current user request.' },
        base: { oneOf: [{ type: 'string' }, { type: 'number' }], description: 'Exact mounted knowledge-base id or exact name returned by knowledge_base_search.' },
        limit: { type: 'integer', description: 'Maximum ranked results, default 8 and maximum 20.' },
      },
      required: ['query', 'base'],
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      try {
        // info 参数校验
        const query = readStringArg(args, 'query', 1, 6000);
        const baseRef = parseBaseRef(args);
        const limit = readOptionalIntArg(args, 'limit', 1, 20, 8);
        // info 目标库必须在可召回挂载范围
        const mounts = await deps.getMounts();
        const target = findKnowledgeToolMount(mounts, baseRef);
        if (!target) {
          return errorText(
            `知识库 ${JSON.stringify(baseRef)} 不在本轮可召回挂载范围内；请先调用 knowledge_base_search 确认已挂载知识库`,
          );
        }
        const base = await AIKnowledgeStore.getKnowledgeDetail(target.knowledgeBaseId);
        if (!base) {
          return errorText(`未找到知识库: ${target.knowledgeBaseId}`);
        }
        // info 向量/混合模式按需生成查询向量，失败时退回关键词检索
        let queryVector: number[] | undefined;
        const supportsVector = base.searchMode === 'hybrid' || base.searchMode === 'vector';
        if (supportsVector && base.embeddingModelId) {
          try {
            queryVector =
              (await EmbeddingService.generateEmbedding(base.embeddingModelId, query)) ?? undefined;
          } catch (error) {
            aiLogger.warn(`[knowledge_search] 查询向量生成失败，降级关键词检索: ${String(error)}`);
          }
        }
        // info 调用既有知识库检索服务
        const results = await KnowledgeSearchService.search({
          query,
          knowledgeBaseId: target.knowledgeBaseId,
          queryVector,
          topK: limit,
        });
        if (results.length === 0) {
          return jsonText({
            query,
            knowledgeBaseId: target.knowledgeBaseId,
            knowledgeBaseName: target.name,
            results: [],
            message: 'No matches in this mounted knowledge base. Try broader or different terms.',
          });
        }
        const codec = getKnowledgeHandleCodec();
        return jsonText({
          query,
          knowledgeBaseId: target.knowledgeBaseId,
          knowledgeBaseName: target.name,
          results: results.map((item) => ({
            itemId: item.itemId,
            itemName: item.itemName,
            itemPath: item.itemPath,
            chunkId: item.chunkId,
            score: Number(item.score.toFixed(4)),
            scoreKind: item.scoreKind,
            handle: codec.sign(deps.context.threadId, target.knowledgeBaseId, item.itemId),
          })),
          next: 'Use knowledge_read with an exact handle to read the full document. Do not construct handles.',
        });
      } catch (error) {
        return errorText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
