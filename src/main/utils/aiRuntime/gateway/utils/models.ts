/**
 * API Gateway 模型工具
 *
 * 适配：移除特有引用（ModelService、ProviderService、@shared/ 等）
 * 简化为本地实现，返回网关可路由的模型列表。
 */

import { aiLogger } from '../../../logger'

export interface ApiModel {
  id: string
  object: 'model'
  created: number
  owned_by: string
}

export interface ApiModelsResponse {
  object: 'list'
  data: ApiModel[]
}

export interface ModelsFilter {
  offset?: number
  limit?: number
}

export interface ResolvedGatewayModelAddress {
  providerId: string
  apiModelId: string
  uniqueModelId: string
  provider: { id: string }
}

/**
 * 解析网关模型地址 "providerId:apiModelId" 格式。
 * 简化版：仅做格式校验，不查询数据层。
 */
export function resolveGatewayModelAddress(modelAddress: string): ResolvedGatewayModelAddress {
  const sepIdx = modelAddress.indexOf(':')
  if (sepIdx <= 0 || sepIdx >= modelAddress.length - 1) {
    throw new Error(`Invalid model format: "${modelAddress}". Expected "providerId:apiModelId".`)
  }

  const providerId = modelAddress.slice(0, sepIdx)
  const apiModelId = modelAddress.slice(sepIdx + 1)

  return { providerId, apiModelId, uniqueModelId: `${providerId}::${apiModelId}`, provider: { id: providerId } }
}

/**
 * 获取模型列表。
 * 简化版：返回一个占位模型列表。
 */
export async function getModels(filter: ModelsFilter = {}): Promise<ApiModelsResponse> {
  try {
    // 返回一个占位模型条目，表示网关可用
    const models: ApiModel[] = [
      {
        id: 'gateway:default',
        object: 'model',
        created: Math.floor(Date.now() / 1000),
        owned_by: 'gateway',
      },
    ]

    let modelData = models
    const offset = filter.offset ?? 0
    const limit = filter.limit
    if (limit !== undefined) {
      modelData = modelData.slice(offset, offset + limit)
    } else if (offset > 0) {
      modelData = modelData.slice(offset)
    }

    aiLogger.info(`[GatewayModels] 模型列表已返回: ${modelData.length} 个`)
    return { object: 'list', data: modelData }
  } catch (error) {
    aiLogger.error(`[GatewayModels] 获取模型列表失败: ${error instanceof Error ? error.message : String(error)}`)
    return { object: 'list', data: [] }
  }
}