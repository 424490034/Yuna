/**
 * /v1/models 路由（模型列表）
 */

import { Elysia } from 'elysia'
import * as z from 'zod'

import { getModels } from '../utils/models'

/** 查询参数校验。 */
const ApiModelsFilterSchema = z.object({
  offset: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).optional(),
})

/** GET /v1/models 路由。 */
export const modelsRoutes = new Elysia({ prefix: '/models' }).get(
  '/',
  async ({ query }) => getModels(query),
  {
    query: ApiModelsFilterSchema,
    detail: { tags: ['Models'], summary: 'List available models' },
  },
)