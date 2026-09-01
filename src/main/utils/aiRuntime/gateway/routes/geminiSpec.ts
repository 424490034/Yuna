// info /v1beta gemini 路由的路径解析与请求规格纯函数（无运行时依赖，可单测）
import {
  isReservedGeminiGatewayModelId,
  normalizeAntigravityModelPath,
  stripGeminiGatewayModelSuffix,
} from '../../../../../shared/utils/apiGateway'

/** /v1beta 支持的生成方法集合 */
export const GEMINI_GENERATE_METHODS = new Set([
  'generateContent',
  'streamGenerateContent',
  // info countTokens：Gemini 客户端调用以计算输入 token 数（此前缺失导致客户端报错降级）
  'countTokens',
])

/** 解析 models/{model}:{method} 路径段：model 含冒号，method 取最后一个冒号后段 */
export function parseModelMethod(
  raw: string,
): { model: string; method: string } | null {
  const lastColon = raw.lastIndexOf(':')
  if (lastColon <= 0 || lastColon >= raw.length - 1) return null
  // info 哨兵剥离在拆分后进行，路由只见真实地址
  return {
    model: stripGeminiGatewayModelSuffix(raw.slice(0, lastColon)),
    method: raw.slice(lastColon + 1),
  }
}

/** 生成请求规格：路径 + 方法合法性 + 流式判定 + antigravity 地址归一化一次性完成 */
export function buildGeminiRequestSpec(
  raw: string,
): { model: string; method: string; streaming: boolean } | null {
  const parsed = parseModelMethod(raw)
  if (!parsed) return null
  if (!GEMINI_GENERATE_METHODS.has(parsed.method)) return null
  // info antigravity 的 gemini-api://<providerId>/models/<model> 路径还原为 providerId:model 地址
  const model = normalizeAntigravityModelPath(parsed.model)
  // info 剥离哨兵后仍是保留 id（哨兵嵌在中段）不可路由
  if (isReservedGeminiGatewayModelId(model)) return null
  return {
    model,
    method: parsed.method,
    streaming: parsed.method === 'streamGenerateContent',
  }
}
