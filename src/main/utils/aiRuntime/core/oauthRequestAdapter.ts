/**
 * oauthRequestAdapter — OAuth 请求形态适配 fetch 工厂（洋葱圈 Core 层）
 *
 * 本文件承载 antigravity Cloud Code Assist 信封适配，并转出 Claude OAuth 适配
 * （见 claudeOAuthFetch / claudeOAuthBodyCore）以保持既有导入路径稳定。
 */

import {
  buildAntigravityEnvelope,
  createAntigravityEnvelopeState,
  type AntigravityEnvelopeState,
} from './antigravityEnvelopeCore';
import { adaptAntigravityResponse } from './antigravityResponseCore';

// Claude OAuth 适配转出：既有调用方沿用本模块路径
export {
  createClaudeOAuthFetch,
  getClaudeIdentityInstallId,
  isClaudeOAuthAccessToken,
  rebindClaudeOAuthRequestBodyIdentity,
  type ClaudeOAuthIdentityOptions,
} from './claudeOAuthFetch';

/** antigravity Cloud Code Assist 常量 */
const ANTIGRAVITY_BASE_URL = 'https://cloudcode-pa.googleapis.com';
const ANTIGRAVITY_USER_AGENT = 'antigravity/1.21.9 darwin/arm64';

/** 是否 Claude 模型（Antigravity 复用 Anthropic 模型线） */
function isAntigravityClaudeModel(modelId: string): boolean {
  return modelId.toLowerCase().includes('claude');
}

/** 是否 Gemini 模型（非 Gemini 统一走非 Gemini 用量标签） */
function isAntigravityGeminiModel(modelId: string): boolean {
  return modelId.toLowerCase().includes('gemini');
}

/**
 * 从标准 Gemini 请求 URL 解析目标操作（:streamGenerateContent / :generateContent）
 */
function antigravityTargetPath(urlPath: string): string | null {
  if (urlPath.includes(':streamGenerateContent')) {
    return '/v1internal:streamGenerateContent?alt=sse';
  }
  if (urlPath.includes(':generateContent')) {
    return '/v1internal:generateContent';
  }
  return null;
}

/**
 * antigravity OAuth 请求 fetch 适配：标准 Gemini wire 请求重包装为 Cloud Code Assist 信封。
 * AI SDK google provider 构建标准 Gemini body（contents/generationConfig/systemInstruction/tools），
 * 本适配改写 URL 到 v1internal 端点并把 body 装入 {model, project, request} 信封；
 * 响应为标准 Gemini SSE 分块，对 AI SDK 透传。
 */
export function createAntigravityOAuthFetch(params: {
  modelId: string;
  projectId: string;
  accessToken: string;
  baseFetch?: typeof fetch;
}): typeof fetch {
  const { modelId, projectId, accessToken, baseFetch = fetch } = params;
  // info 会话级 identity：跨请求保持 agentId/trajectoryId/sessionId 与 step 单调
  let envelopeState: AntigravityEnvelopeState = createAntigravityEnvelopeState();
  return (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const parsed = new URL(url);
    const targetPath = antigravityTargetPath(parsed.pathname);
    if (!targetPath) {
      // info 非 Gemini 生成端点（如模型发现）原样透传
      return baseFetch(input, init);
    }
    const targetUrl = `${ANTIGRAVITY_BASE_URL}${targetPath}`;
    let envelope: Record<string, unknown> = {};
    try {
      const rawBody = typeof init?.body === 'string' ? init.body : '';
      const geminiBody = rawBody
        ? (JSON.parse(rawBody) as Record<string, unknown>)
        : {};
      const result = buildAntigravityEnvelope({
        body: geminiBody,
        modelId,
        projectId,
        state: envelopeState,
        isClaudeModel: isAntigravityClaudeModel(modelId),
        isNonGeminiModel: !isAntigravityGeminiModel(modelId),
        isImageModel: modelId.includes('image'),
      });
      envelopeState = result.state;
      envelope = result.envelope;
    } catch {
      /* body 解析失败时发空信封（由服务端报错） */
    }
    const headers = new Headers(init?.headers ?? undefined);
    // info Google SDK 的 x-goog-api-key 换为 OAuth Bearer
    headers.delete('x-goog-api-key');
    headers.set('authorization', `Bearer ${accessToken}`);
    headers.set('content-type', 'application/json');
    headers.set('user-agent', ANTIGRAVITY_USER_AGENT);
    const response = await baseFetch(targetUrl, {
      ...init,
      headers,
      body: JSON.stringify(envelope),
    });
    // info Cloud Code Assist 在标准 Gemini 分块外多一层 response 包装，此处解包；
    // info 同时记录本轮响应 id，作为下一轮 labels.last_execution_id
    return adaptAntigravityResponse(response, (executionId) => {
      envelopeState = { ...envelopeState, lastExecutionId: executionId };
    });
  }) as unknown as typeof fetch;
}
