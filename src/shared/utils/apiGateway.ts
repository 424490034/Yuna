// info 网关模型地址格式化与 gemini 哨兵后缀工具（网关/CodeCli/启动侧共用）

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
