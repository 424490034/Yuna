/**
 * API Gateway 模型工具
 *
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
 * 去掉尾部空白与长上下文标记（大小写不敏感）。
 * 标记只影响客户端上下文窗口判定，不参与上游模型寻址。
 */
function stripContextMarker(apiModelId: string): string {
  return apiModelId.replace(/\s*\[1m\]\s*$/i, '').trimEnd()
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
  const rawApiModelId = modelAddress.slice(sepIdx + 1)

  const accounts = await getProviderService().listAccounts()
  const account = accounts.find((item) => item.id === providerId)
  if (!account || !account.enabled) {
    throw new Error(`Provider "${providerId}" 未找到或已禁用`)
  }
  if (!(await hasValidSecret(account.id))) {
    throw new Error(`Provider "${providerId}" 未配置有效的 API Key`)
  }

  // info 长上下文标记回退：客户端会在模型 id 尾部追加标记（如 claude-opus-5[1M]）以启用百万级上下文，
  // info 上游不认该后缀，需在账户模型清单中回退到剥离标记后的 id；
  // info 精确 id 优先——目录中本身带标记的模型仍按原 id 寻址
  const apiModelId = resolveApiModelId(account, rawApiModelId)

  return {
    providerId,
    apiModelId,
    uniqueModelId: `${providerId}::${apiModelId}`,
    provider: { id: providerId },
  }
}

/**
 * 在账户模型清单中解析实际寻址用的模型 id。
 * 清单 = 账户主模型 + 用户多模型列表；精确命中优先，
 * 否则剥离长上下文标记后回退匹配（无标记形态与清单项一致才命中）。
 */
function resolveApiModelId(
  account: { model?: string | null; metadata?: { customModels?: string[] } | null },
  rawApiModelId: string,
): string {
  const candidates = new Set<string>()
  if (account.model) candidates.add(account.model)
  for (const custom of account.metadata?.customModels ?? []) {
    if (custom) candidates.add(custom)
  }
  // info 清单为空时不做回退（原样透传，交由上游判定）
  if (candidates.size === 0) return rawApiModelId
  // info 精确命中优先
  if (candidates.has(rawApiModelId)) return rawApiModelId
  // info 剥离标记后回退匹配
  const normalized = stripContextMarker(rawApiModelId)
  if (normalized && normalized !== rawApiModelId && candidates.has(normalized)) {
    return normalized
  }
  return rawApiModelId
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
