/**
 * oauthRequestAdapter — OAuth 请求形态适配 fetch 工厂（洋葱圈 Core 层）
 *
 * IDE 登录链路落库的 OAuth provider 请求形态与标准 API Key 不同：
 * - claude：Bearer 鉴权（禁 x-api-key）+ OAuth beta 标志 + ?beta=true 查询参数 +
 * - antigravity：标准 Gemini 请求重包装为 Cloud Code Assist 信封协议
 *
 * 响应侧：cloudcode 返回标准 Gemini SSE 分块、Anthropic OAuth 返回标准 messages SSE，
 * 对 AI SDK 透传即可，无需改写。
 */

import { randomUUID } from 'node:crypto';
import {
  buildAntigravityEnvelope,
  createAntigravityEnvelopeState,
  type AntigravityEnvelopeState,
} from './antigravityEnvelopeCore';
import { adaptAntigravityResponse } from './antigravityResponseCore';
// 账户身份：元数据 user_id 由服务账户派生，同一会话跨请求/轮换保持稳定
import {
  buildClaudeAccountMetadataUserId,
  rebindClaudeAccountMetadataUserId,
} from './providerAccountIdentityCore';

/** claude OAuth 访问令牌特征 */
export function isClaudeOAuthAccessToken(token: string | undefined | null): boolean {
  return String(token ?? '').includes('sk-ant-oat');
}

/**
 * claude OAuth 完整 beta 标志全集（claude-code 在首，
 * 含缓存 scope/结构化输出/高效工具等能力声明——beta 为能力声明多发无害，缺失反而成指纹差异）
 */
const CLAUDE_OAUTH_BETA_FLAGS =
  'claude-code-20250219,oauth-2025-04-20,interleaved-thinking-2025-05-14,context-management-2025-06-27,prompt-caching-scope-2026-01-05,structured-outputs-2025-12-15,fast-mode-2026-02-01,redact-thinking-2026-02-12,token-efficient-tools-2026-03-28';

/** 进程级安装标识（同一进程内设备身份稳定，跨重启由安装目录另行覆盖） */
const RUNTIME_INSTALL_ID = randomUUID();

/** 进程级默认会话标识（未注入会话时避免每次请求随机漂移） */
const RUNTIME_CLAUDE_SESSION_ID = randomUUID();

/** Claude OAuth 身份选项 */
export interface ClaudeOAuthIdentityOptions {
  /** 安装标识（缺省进程级常量） */
  installId?: string;
  /** 会话标识读取（缺省进程级常量） */
  sessionId?: () => string | undefined;
  /** 服务账户键读取（缺省按 Authorization 凭证派生） */
  accountKey?: () => string | undefined;
}

/** 取安装标识（供轮换侧重绑复用同一派生域） */
export function getClaudeIdentityInstallId(): string {
  return RUNTIME_INSTALL_ID;
}

/**
 * 轮换后重绑 Claude 请求体里的元数据身份
 *
 * 仅处理 JSON 请求体与 JSON 形状 user_id；会话标识保留（缓存断点稳定），
 * 账户维度切换到实际服务凭证。
 *
 * @param body 原始请求体
 * @param accountKey 目标服务账户键
 * @param sessionId 可选会话覆盖
 * @returns 重绑后的请求体
 */
export function rebindClaudeOAuthRequestBodyIdentity(
  body: string,
  accountKey: string,
  sessionId?: string,
): string {
  if (!body.trim().startsWith('{')) {
    return body;
  }
  try {
    const payload = JSON.parse(body) as { metadata?: { user_id?: unknown } };
    const userId = payload.metadata?.user_id;
    if (typeof userId !== 'string' || userId.length === 0) {
      return body;
    }
    const nextUserId = rebindClaudeAccountMetadataUserId(userId, {
      installId: RUNTIME_INSTALL_ID,
      accountKey,
      ...(sessionId?.trim() ? { sessionId } : {}),
    });
    if (nextUserId === userId) {
      return body;
    }
    payload.metadata = { ...(payload.metadata ?? {}), user_id: nextUserId };
    return JSON.stringify(payload);
  } catch {
    return body;
  }
}

/** 取当前生效的服务账户键（显式注入优先，否则用 Bearer 凭证） */
function resolveServingAccountKey(
  options: ClaudeOAuthIdentityOptions | undefined,
  bearer: string,
): string {
  const explicit = options?.accountKey?.()?.trim();
  if (explicit) {
    return explicit;
  }
  const token = bearer.toLowerCase().startsWith('bearer ')
    ? bearer.slice('bearer '.length).trim()
    : bearer.trim();
  return token;
}

/** 取当前生效的会话标识（显式注入优先，否则进程级常量） */
function resolveIdentitySessionId(options: ClaudeOAuthIdentityOptions | undefined): string {
  const explicit = options?.sessionId?.()?.trim();
  return explicit || RUNTIME_CLAUDE_SESSION_ID;
}

/**
 * claude OAuth 请求 fetch 适配：
 * 1. URL 追加 beta=true 查询参数（OAuth 端点要求）；
 * 2. 移除 x-api-key，改为 Authorization Bearer；
 * 3. 合并 OAuth beta 标志到 anthropic-beta；
 * 4. body 注入 metadata.user_id（缺省时伪装生成）。
 */
export function createClaudeOAuthFetch(
  baseFetch: typeof fetch = fetch,
  identity?: ClaudeOAuthIdentityOptions,
): typeof fetch {
  return (async (
    input: string | URL | globalThis.Request,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    // info 追加 beta=true 查询参数（幂等）
    const targetUrl = url.includes('beta=true') ? url : `${url}${url.includes('?') ? '&' : '?'}beta=true`;
    const headers = new Headers(init?.headers ?? undefined);
    // info Bearer 鉴权替代 x-api-key（OAuth 端点不接受 x-api-key 携带 OAuth token）
    const authHeader = headers.get('authorization') ?? '';
    const bearer = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader
      : `Bearer ${headers.get('x-api-key') ?? ''}`;
    headers.delete('x-api-key');
    headers.set('authorization', bearer);
    // info 合并 OAuth beta 标志（保留 SDK 侧已有的模型相关 flags）
    const existingBeta = headers.get('anthropic-beta') ?? '';
    const flagSet = new Set(
      `${existingBeta},${CLAUDE_OAUTH_BETA_FLAGS}`
        .split(',')
        .map((f) => f.trim())
        .filter(Boolean),
    );
    headers.set('anthropic-beta', [...flagSet].join(','));
    // AI SDK 非 Stainless 系不产生这些头，缺失即成为 UA 之外最强的客户端识别信号
    headers.set('x-app', 'cli');
    headers.set('x-stainless-retry-count', '0');
    headers.set('x-stainless-runtime', 'node');
    headers.set('x-stainless-lang', 'js');
    headers.set('x-stainless-timeout', '600');
    headers.set('x-stainless-package-version', '0.74.0');
    headers.set('x-stainless-runtime-version', 'v24.3.0');
    headers.set('x-stainless-os', 'MacOS');
    headers.set('x-stainless-arch', 'arm64');
    headers.set('x-client-request-id', randomUUID());
    headers.set('connection', 'keep-alive');
    // info body 注入 metadata.user_id：由服务账户派生设备/账户维度，会话维度跨请求稳定；
    // info 轮换只更换账户维度，缓存断点（会话）不失效
    let body = typeof init?.body === 'string' ? init.body : undefined;
    if (body && body.trim().startsWith('{')) {
      try {
        const payload = JSON.parse(body) as {
          metadata?: { user_id?: unknown };
        };
        const accountKey = resolveServingAccountKey(identity, bearer);
        const sessionId = resolveIdentitySessionId(identity);
        const installId = identity?.installId?.trim() || RUNTIME_INSTALL_ID;
        const userId = payload.metadata?.user_id;
        const nextUserId =
          typeof userId !== 'string' || userId.length === 0
            ? buildClaudeAccountMetadataUserId({ installId, accountKey, sessionId })
            : rebindClaudeAccountMetadataUserId(userId, { installId, accountKey, sessionId });
        if (nextUserId !== userId) {
          payload.metadata = { ...(payload.metadata ?? {}), user_id: nextUserId };
          body = JSON.stringify(payload);
        }
      } catch {
        /* body 非法 JSON 时透传，由发送端处理 */
      }
    }
    const nextInit: RequestInit = {
      ...init,
      headers,
      ...(body !== undefined ? { body } : {}),
    };
    return baseFetch(targetUrl, nextInit);
  }) as unknown as typeof fetch;
}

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
