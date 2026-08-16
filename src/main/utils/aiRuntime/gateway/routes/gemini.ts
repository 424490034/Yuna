// info /v1beta Gemini Generative Language 方言路由
// info 独立 local 鉴权（不影响 /v1），接受 x-goog-api-key 与 ?key=（x-api-key/Bearer 兼容）
import { bearer } from '@elysia/bearer'
import { Elysia } from 'elysia'

import { googleEnvelope } from '../errors'
import { authorizeApiRequest } from '../middleware/auth'
import { processMessage } from '../proxyStream'
import { getModels } from '../utils/models'
import { buildGeminiRequestSpec } from './geminiSpec'
import { GeminiGenerateContentBodySchema } from './schemas'

/** Google invalid_argument 400 错误信封 */
const invalidArgument = (message: string) => ({
  error: { code: 400, message, status: 'INVALID_ARGUMENT' },
})

// info 粗略 token 估算（无真实 tokenizer 时的降级实现）
function approximateTokenSize(text: string): number {
  return Math.ceil(text.length / 1.5)
}

// info Gemini countTokens 请求体中的估算（parts 文本 + inline_data 图片）
// info 响应格式对齐官方：{ totalTokens: number }
function estimateGeminiTokenCount(body: unknown): number {
  const input = body as {
    contents?: Array<{
      parts?: Array<Record<string, unknown>>
    }>
    systemInstruction?: { parts?: Array<Record<string, unknown>> }
  }
  let totalTokens = 0

  // info systemInstruction.parts
  for (const part of input.systemInstruction?.parts ?? []) {
    if (typeof part.text === 'string') {
      totalTokens += approximateTokenSize(part.text)
    }
  }

  for (const content of input.contents ?? []) {
    for (const part of content.parts ?? []) {
      if (typeof part.text === 'string') {
        totalTokens += approximateTokenSize(part.text)
      }
      // info 图片 part 体积估算（Gemini inline_data / file_data）
      const inlineData = part.inlineData as
        | { data?: string }
        | undefined
      const fileData = part.fileData as { fileUri?: string } | undefined
      if (inlineData?.data) {
        totalTokens += Math.floor((inlineData.data.length * 0.75) / 100)
      } else if (fileData?.fileUri) {
        totalTokens += 1000
      }
    }
    totalTokens += 3
  }

  return totalTokens
}

/** /v1beta 路由组 */
export const geminiRoutes = new Elysia({ prefix: '/v1beta' })
  .use(bearer())
  .guard({
    as: 'local',
    beforeHandle: ({ bearer, headers, query, set }) => {
      // info gemini 客户端用 x-goog-api-key 或 ?key=，其余 header 兼容
      const googleKey =
        headers['x-goog-api-key'] ??
        (typeof query?.key === 'string' ? query.key : undefined)
      // info 三参签名：googleKey 单独传入第三位
      const failure = authorizeApiRequest(
        headers['x-api-key'],
        bearer,
        googleKey,
      )
      if (!failure) return undefined
      set.status = failure.status
      return googleEnvelope(failure.status, failure.error)
    },
  })
  .post(
    '/models/*',
    async ({ params, body, request, status }) => {
      const spec = buildGeminiRequestSpec(params['*'])
      if (!spec) {
        return status(
          400,
          invalidArgument(
            'Invalid model path. Expected "models/{model}:{method}".',
          ),
        )
      }
      // info countTokens 单独处理：仅做 token 估算，不进入生成链路
      if (spec.method === 'countTokens') {
        return { totalTokens: estimateGeminiTokenCount(body) }
      }
      return processMessage({
        params: body,
        modelString: spec.model,
        streaming: spec.streaming,
        inputFormat: 'gemini',
        outputFormat: 'gemini',
        signal: request.signal,
        // info 透传 headers，processMessage 从自定义 header 提取 providerKey
        headers: request.headers as unknown as Record<
          string,
          string | string[] | undefined
        >,
      })
    },
    {
      body: GeminiGenerateContentBodySchema,
    },
  )
  .get('/models', async () => {
    // info 复用 /v1/models 列表实现，转 gemini列表响应格式
    const models = await getModels()
    return {
      models: models.data.map((m) => ({
        name: `models/${m.id}`,
        displayName: m.id,
      })),
    }
  })
