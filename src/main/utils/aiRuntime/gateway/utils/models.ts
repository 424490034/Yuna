/**
 * API Gateway 模型工具
 *
 * 对齐 cherry-studio-main 的 apiGateway/utils/models.ts：
 * 真实枚举已启用且配置了有效密钥的 Provider 账户及其模型列表，
 * 不再返回占位模型。
 */

import { aiLogger } from '../../../logger'
import { getProviderService } from '../../../openclaw/services/providers/provider-service'
import { getProviderSecret } from '../../../openclaw/services/secrets/secret-store'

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
 * 判断账户是否具备有效的上游密钥（api_key 需 apiKey，oauth 需 accessToken，local 免密钥）。
 */
async function hasValidSecret(accountId: string): Promise<boolean> {
  const secret = await getProviderSecret(accountId)
  if (!secret) return false
  if (secret.type === 'api_key') return !!secret.apiKey
  if (secret.type === 'oauth') return !!secret.accessToken
  return true
}

/**
 * 解析网关模型地址 "providerId:apiModelId" 格式，
 * 并校验 providerId 对应的账户真实存在、已启用且具备有效密钥。
 */
export async function resolveGatewayModelAddress(
  modelAddress: string,
): Promise<ResolvedGatewayModelAddress> {
  const sepIdx = modelAddress.indexOf(':')
  if (sepIdx <= 0 || sepIdx >= modelAddress.length - 1) {
    throw new Error(
      `Invalid model format: "${modelAddress}". Expected "providerId:apiModelId".`,
    )
  }

  const providerId = modelAddress.slice(0, sepIdx)
  const apiModelId = modelAddress.slice(sepIdx + 1)

  const accounts = await getProviderService().listAccounts()
  const account = accounts.find((item) => item.id === providerId)
  if (!account || !account.enabled) {
    throw new Error(`Provider "${providerId}" 未找到或已禁用`)
  }
  if (!(await hasValidSecret(account.id))) {
    throw new Error(`Provider "${providerId}" 未配置有效的 API Key`)
  }

  return {
    providerId,
    apiModelId,
    uniqueModelId: `${providerId}::${apiModelId}`,
    provider: { id: providerId },
  }
}

/**
 * 获取模型列表：枚举已启用且有有效密钥的账户（主模型 + 多模型列表）。
 */
export async function getModels(
  filter: ModelsFilter = {},
): Promise<ApiModelsResponse> {
  try {
    const accounts = await getProviderService().listAccounts()
    const created = Math.floor(Date.now() / 1000)
    const models: ApiModel[] = []

    for (const account of accounts) {
      if (!account.enabled) continue
      if (!(await hasValidSecret(account.id))) continue

      // info 账户主模型 + 用户多模型列表（customModels）均为网关可路由模型
      const modelIds = new Set<string>()
      if (account.model) modelIds.add(account.model)
      for (const custom of account.metadata?.customModels ?? []) {
        if (custom) modelIds.add(custom)
      }

      for (const modelId of modelIds) {
        models.push({
          id: `${account.id}:${modelId}`,
          object: 'model',
          created,
          owned_by: account.id,
        })
      }
    }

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
    aiLogger.error(
      `[GatewayModels] 获取模型列表失败: ${error instanceof Error ? error.message : String(error)}`,
    )
    return { object: 'list', data: [] }
  }
}
