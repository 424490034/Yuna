/**
 * knowledgeToolContentOps — knowledge_grep / knowledge_tree / knowledge_read 操作实现
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { getKnowledgeHandleCodec } from './knowledgeHandleCodec';
import type { EffectiveKnowledgeMount } from './knowledgeMountCore';
import { findKnowledgeToolMount } from './knowledgeToolMounts';
import {
  errorText,
  jsonText,
  type KnowledgeOperation,
  type KnowledgeToolContext,
} from './knowledgeToolTypes';
import {
  buildKnowledgeTree,
  compileTextMatcher,
  paginateKnowledgeContent,
  parseBaseRef,
  readOptionalBoolArg,
  readOptionalIntArg,
  readOptionalStringArg,
  readStringArg,
} from './knowledgeToolOpsCore';

// info 内容类操作依赖
export interface KnowledgeContentOpDeps {
  /** 获取本轮可召回挂载 */
  getMounts: () => Promise<EffectiveKnowledgeMount[]>;
  /** 当前工具上下文 */
  context: KnowledgeToolContext;
}

/**
 * 创建 knowledge_grep 操作（按名称/路径匹配知识项）
 * @param deps 操作依赖
 * @returns 操作定义
 */
export function createKnowledgeGrepOp(deps: KnowledgeContentOpDeps): KnowledgeOperation {
  return {
    name: 'knowledge_grep',
    summary: 'Match knowledge item names or paths in one mounted knowledge base by keyword or regex.',
    description:
      'Search item names and relative paths inside one mounted knowledge base for recall. Use when you need to locate a document by title/path; returns matching itemIds (use knowledge_search to find content or handles). Supports keyword or regular expression, case-insensitive by default.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        base: { oneOf: [{ type: 'string' }, { type: 'number' }], description: 'Exact mounted knowledge-base id or name.' },
        pattern: { type: 'string', description: 'Keyword or regular expression to match item names/paths.' },
        isRegex: { type: 'boolean', description: 'Treat pattern as regular expression; default false.' },
        caseSensitive: { type: 'boolean', description: 'Case-sensitive matching; default false.' },
        limit: { type: 'integer', description: 'Maximum matched items, default 20 and maximum 50.' },
      },
      required: ['base', 'pattern'],
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      try {
        // info 参数校验
        const baseRef = parseBaseRef(args);
        const pattern = readStringArg(args, 'pattern', 1, 500);
        const isRegex = readOptionalBoolArg(args, 'isRegex', false);
        const caseSensitive = readOptionalBoolArg(args, 'caseSensitive', false);
        const limit = readOptionalIntArg(args, 'limit', 1, 50, 20);
        // info 目标库必须在可召回挂载范围
        const mounts = await deps.getMounts();
        const target = findKnowledgeToolMount(mounts, baseRef);
        if (!target) {
          return errorText(
            `知识库 ${JSON.stringify(baseRef)} 不在本轮可召回挂载范围内；请先调用 knowledge_base_search 确认已挂载知识库`,
          );
        }
        // info 编译匹配器（无效正则报错）
        const matcher = compileTextMatcher(pattern, isRegex, caseSensitive);
        // info 遍历知识项名称/路径
        const items = await AIKnowledgeStore.getItemsByBaseId(target.knowledgeBaseId);
        const results: Array<{
          itemId: string;
          name: string;
          path: string;
          status: string;
          matchField: 'name' | 'path' | 'both';
        }> = [];
        for (const item of items) {
          const nameMatched = matcher(item.name);
          const pathMatched = matcher(item.path);
          if (!nameMatched && !pathMatched) {
            continue;
          }
          results.push({
            itemId: item.id,
            name: item.name,
            path: item.path,
            status: item.status,
            matchField: nameMatched && pathMatched ? 'both' : nameMatched ? 'name' : 'path',
          });
          if (results.length >= limit) {
            break;
          }
        }
        return jsonText({ baseId: target.knowledgeBaseId, pattern, results, totalMatches: results.length });
      } catch (error) {
        return errorText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/**
 * 创建 knowledge_tree 操作（知识库目录组织结构）
 * @param deps 操作依赖
 * @returns 操作定义
 */
export function createKnowledgeTreeOp(deps: KnowledgeContentOpDeps): KnowledgeOperation {
  return {
    name: 'knowledge_tree',
    summary: 'Return the directory tree of one mounted knowledge base.',
    description:
      'Return the directory/tree organisation of one mounted knowledge base (item names, paths, status, chunkCount and itemIds). Use to understand how documents are organised before searching.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        base: { oneOf: [{ type: 'string' }, { type: 'number' }], description: 'Exact mounted knowledge-base id or name.' },
      },
      required: ['base'],
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      try {
        // info 参数校验
        const baseRef = parseBaseRef(args);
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
        const items = await AIKnowledgeStore.getItemsByBaseId(target.knowledgeBaseId);
        return jsonText({
          knowledgeBase: { id: base.id, name: base.name, description: base.description ?? '' },
          tree: buildKnowledgeTree(items),
          totalItems: items.length,
        });
      } catch (error) {
        return errorText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}

/**
 * 创建 knowledge_read 操作（按签名句柄分页读取正文）
 * @param deps 操作依赖
 * @returns 操作定义
 */
export function createKnowledgeReadOp(deps: KnowledgeContentOpDeps): KnowledgeOperation {
  return {
    name: 'knowledge_read',
    summary: 'Read one knowledge document page by page using the exact handle returned by search/hints.',
    description:
      'Read one knowledge item using the exact short session-bound handle returned by knowledge_search or automatically retrieved hints. Handles are session-bound and expire after restart; if a handle is rejected, search again and use the new handle. Long documents are paginated (about 8000 characters per page); when hasNext is true call again with page+1. Optional keyword filters lines containing that keyword.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        handle: { type: 'string', description: 'Exact opaque handle returned by knowledge_search or automatic recall hints. Never construct or modify it.' },
        page: { type: 'integer', description: 'Page number starting from 1; default 1.' },
        keyword: { type: 'string', description: 'Optional keyword filter; only lines containing this keyword are returned.' },
      },
      required: ['handle'],
    },
    async execute(args: Record<string, unknown>): Promise<string> {
      try {
        // info 参数校验
        const handle = readStringArg(args, 'handle', 1, 4096);
        const page = readOptionalIntArg(args, 'page', 1, Number.MAX_SAFE_INTEGER, 1);
        const keyword = readOptionalStringArg(args, 'keyword', 500);
        // info 校验句柄（格式/签名/当前会话绑定）
        const verification = getKnowledgeHandleCodec().verify(handle, deps.context.threadId);
        if (!verification.ok) {
          return errorText(`${verification.message}（${verification.code}）`);
        }
        // info 重新解析挂载范围，确认句柄中知识库仍在本轮可读取范围
        const mounts = await deps.getMounts();
        const baseId = verification.payload.knowledgeBaseId;
        if (!mounts.some((mount) => mount.knowledgeBaseId === baseId)) {
          return errorText('该知识项所属知识库不在本轮可读取的挂载范围内；请重新检索可用的挂载库');
        }
        // info 校验知识项存在与归属
        const item = await AIKnowledgeStore.getItemById(verification.payload.itemId);
        if (!item) {
          return errorText(`未找到知识项: ${verification.payload.itemId}`);
        }
        if (item.baseId !== baseId) {
          return errorText('知识项不属于句柄指定的知识库');
        }
        // info 读取分块并拼接正文
        const chunks = await AIKnowledgeStore.getChunksByItemId(item.id);
        if (chunks.length === 0) {
          return errorText('该知识项没有可读取的内容');
        }
        const fullContent = chunks.map((chunk) => chunk.content).join('\n\n');
        const paged = paginateKnowledgeContent(fullContent, page, keyword);
        return jsonText({
          itemId: item.id,
          itemName: item.name,
          page: paged.page,
          totalPages: paged.totalPages,
          content: paged.content,
          hasNext: paged.hasNext,
        });
      } catch (error) {
        return errorText(error instanceof Error ? error.message : String(error));
      }
    },
  };
}
