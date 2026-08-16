// info /v1beta gemini 路由的路径解析与请求规格纯函数（无运行时依赖，可单测）
import {
  isReservedGeminiGatewayModelId,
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

/** 生成请求规格：路径 + 方法合法性 + 流式判定一次性完成 */
export function buildGeminiRequestSpec(
  raw: string,
): { model: string; method: string; streaming: boolean } | null {
  const parsed = parseModelMethod(raw)
  if (!parsed) return null
  if (!GEMINI_GENERATE_METHODS.has(parsed.method)) return null
  // info 剥离哨兵后仍是保留 id（哨兵嵌在中段）不可路由
  if (isReservedGeminiGatewayModelId(parsed.model)) return null
  return {
    ...parsed,
    streaming: parsed.method === 'streamGenerateContent',
  }
}
