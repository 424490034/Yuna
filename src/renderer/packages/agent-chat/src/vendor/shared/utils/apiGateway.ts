// info 网关模型地址格式化与 gemini 哨兵后缀工具（网关/CodeCli/启动侧共用）

/**
 * Antigravity CLI 自定义模型路径中的分隔符（gemini-api://<providerId>/models/<apiModelId>）。
 * 生产方（nodeServer codeCli runtime）与网关解析侧（geminiSpec）必须使用同一常量。
 */
export const ANTIGRAVITY_MODEL_PATH_SEPARATOR = '/models/'

/** 网关可路由的模型地址：providerId:apiModelId（单冒号，网关按首个冒号拆分） */
export function formatGatewayModelId(
  providerId: string,
  apiModelId: string,
): string {
  // info 单冒号地址无法回拆 providerId 本身含冒号的场景，直接抛错防止静默路由错位
  if (providerId.includes(':')) {
    throw new Error(
      `Provider id "${providerId}" contains ":" and cannot be addressed through the API gateway`,
    )
  }
  return `${providerId}:${apiModelId}`
}

/**
 * 将 Antigravity 的 gemini-api:// 自定义模型路径还原为网关可路由的
 * providerId:apiModelId 地址（无 /models/ 分隔符时原样返回）。
 */
export function normalizeAntigravityModelPath(model: string): string {
  const separator = ANTIGRAVITY_MODEL_PATH_SEPARATOR
  const separatorIndex = model.indexOf(separator)
  if (separatorIndex <= 0) return model

  const providerId = model.slice(0, separatorIndex)
  const apiModelId = model.slice(separatorIndex + separator.length)
  // info providerId 段含冒号时无法唯一拆分，保持原样交由路由侧拒绝
  if (!apiModelId || providerId.includes(':')) return model
  return `${providerId}:${apiModelId}`
}

/** gemini 哨兵后缀：使地址不被 gemini-cli 的 flash 归一化改写 */
export const GEMINI_GATEWAY_MODEL_SUFFIX = '@yuan'

/** 地址 + 哨兵后缀 */
export function formatGeminiGatewayModelId(
  providerId: string,
  apiModelId: string,
): string {
  return `${formatGatewayModelId(providerId, apiModelId)}${GEMINI_GATEWAY_MODEL_SUFFIX}`
}

/** 剥离一个尾部哨兵（无哨兵原样返回） */
export function stripGeminiGatewayModelSuffix(model: string): string {
  return model.endsWith(GEMINI_GATEWAY_MODEL_SUFFIX)
    ? model.slice(0, -GEMINI_GATEWAY_MODEL_SUFFIX.length)
    : model
}

/** 尾部带哨兵的地址视为保留 id，不可路由 */
export function isReservedGeminiGatewayModelId(id: string): boolean {
  return id.endsWith(GEMINI_GATEWAY_MODEL_SUFFIX)
}
