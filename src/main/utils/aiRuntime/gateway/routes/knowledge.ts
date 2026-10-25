// info 网关知识库路由：暴露本机知识库列表、详情与检索能力
// info 仅回环可达（由 app 级来源守卫保证），鉴权复用 /v1 守卫

import { Elysia } from 'elysia'

import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge'
import { KnowledgeSearchService } from '../../../ai/tools/repository/KnowledgeSearchService'
import { EmbeddingService } from '../../../ai/tools/repository/EmbeddingService'
import { KnowledgeSnapshotReader } from '../../core/KnowledgeSnapshotReader'
import {
  mergeSearchResults,
  normalizeKnowledgeSearchRequest,
  toKnowledgeBaseSummary,
} from '../utils/knowledgeGateway'
import { aiLogger } from '../../../logger'

// info 列表单页拉取上限（知识库数量级远低于该值）
const LIST_LIMIT = 500

/** /v1/knowledge-bases 路由组 */
export const knowledgeRoutes = new Elysia({ prefix: '/knowledge-bases' })
  .get('/', async () => {
    const { list } = await AIKnowledgeStore.getKnowledgeList(1, LIST_LIMIT)
    return { knowledgeBases: list.map(toKnowledgeBaseSummary) }
  })
  .post('/search', async ({ body, status }) => {
    const request = normalizeKnowledgeSearchRequest(body)
    if ('error' in request) {
      return status(400, {
        error: { message: request.error, type: 'invalid_request_error' },
      })
    }
    const { query, knowledgeBaseId, topK } = request

    // info 目标知识库：显式 id 优先，否则检索全部已索引知识库
    const bases =
      knowledgeBaseId === undefined
        ? await KnowledgeSearchService.getIndexedKnowledgeBases()
        : await (async () => {
            const detail = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId)
            return detail ? [detail] : []
          })()
    if (bases.length === 0) {
      return { query, results: [] }
    }

    const collected: Array<{
      chunkId: string
      content: string
      score: number
      rank: number
      itemName: string
      itemPath: string
      knowledgeBaseName: string
      baseId: number
      itemId: string
    }> = []
    for (const base of bases) {
      try {
        // info 混合/向量模式需先生成查询向量，失败时降级为关键词检索
        let queryVector: number[] | undefined
        const supportsVector = base.searchMode === 'hybrid' || base.searchMode === 'vector'
        if (supportsVector && base.embeddingModelId) {
          queryVector =
            (await EmbeddingService.generateEmbedding(base.embeddingModelId, query)) ?? undefined
        }
        const results = await KnowledgeSearchService.search({
          query,
          knowledgeBaseId: base.id,
          queryVector,
          topK: topK * 2,
        })
        collected.push(...results)
      } catch (error) {
        // info 单个知识库检索失败不影响其余库
        aiLogger.warn(`[Gateway] 知识库检索失败 baseId=${base.id}: ${String(error)}`)
      }
    }
    return { query, results: mergeSearchResults(collected, topK) }
  })
  .get('/:id', async ({ params, status }) => {
    const id = Number(params.id)
    if (!Number.isInteger(id) || id <= 0) {
      return status(400, {
        error: { message: 'id must be a positive integer', type: 'invalid_request_error' },
      })
    }
    const detail = await AIKnowledgeStore.getKnowledgeDetail(id)
    if (!detail) {
      return status(404, {
        error: { message: `Knowledge base not found: ${id}`, type: 'invalid_request_error' },
      })
    }
    // info 索引快照：读取向量库配置与索引元数据，读取失败不阻断详情返回
    const snapshot = await KnowledgeSnapshotReader.readSnapshot(id)
    return {
      ...toKnowledgeBaseSummary(detail),
      indexSnapshot: snapshot.success && snapshot.data
        ? {
            config: snapshot.data.config,
            indexMetadata: snapshot.data.indexMetadata,
            chunkCount: snapshot.data.chunkCount,
            readAt: snapshot.data.readAt,
          }
        : null,
    }
  })
