import { createAnthropic } from '@ai-sdk/anthropic';
import { createCohere } from '@ai-sdk/cohere';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type {
  LanguageModelV3,
  EmbeddingModelV2,
  EmbeddingModelV3,
  RerankingModelV3,
  RerankingModelV3CallOptions,
  SharedV3ProviderMetadata,
  SharedV3Warning,
  SharedV3Headers,
} from '@ai-sdk/provider';
import type { AIAssistantRuntimeConfig } from './types';
import { addAnthropicHeaders } from './anthropicHeaders';
import { createNativeLanguageModel } from './nativeLanguageModel';
import { createCordisLanguageModel } from './cordisLanguageModel';
import type { NativeModelTraceContext } from './nativeLanguageModel';
import { fetchWithTransportRetry } from './nativeLanguageModel';
import { withLlmTransportRetry } from './llmTransportCore';
import { createOpenAIResponsesLanguageModel } from './nativeResponsesLanguageModel';
// info Anthropic message-threads（opt-in）：SDK 外接管线程状态与失效重建
import { withAnthropicMessageThreads } from '../ide/chat/anthropicThreads/anthropicThreadFetchCore';
import { buildAnthropicThreadKey } from '../ide/chat/anthropicThreads/anthropicThreadKeyCore';
import { createAnthropicThreadChainStore } from '../ide/chat/anthropicThreads/anthropicThreadStoreCore';
import { resolveAnthropicMessageThreadsConfig } from '../ide/chat/anthropicThreads/anthropicThreadSettingsCore';
// info openai-responses 端点规范化 + opencode Go 网关会话头（纯函数，便于单测）
import {
  buildOpencodeSessionHeaders,
  isOpencodeGatewayVendor,
  resolveResponsesBaseUrl,
} from './responsesEndpointCore';
// info 思考回放护栏：跨模型签名预剥 + 签名类 400 透明重试
import { withThinkingReplayGuard } from './thinkingReplayGuard';
import { aiLogger } from '../../logger';
import { customFetch, systemProxyFetch } from '../observability/customFetch';
import { resolveProxyFetch } from './proxyFetch';
// info provider 并发闸门（环境变量配置；未配置时零行为变化）
import { withProviderConcurrencyFetch } from '../ide/chat/providerConcurrencyCore';
// info 鉴权池轮转（401/403/429 时切换到同端点兄弟账户）
import { withAuthKeyRotation } from './authRotationFetch';
import { createProviderCompatContext } from '../compat/providerCompatRegistry';
import { getProviderBackendConfig } from '../../openclaw/shared/providers/registry';
// info OMP 新增 Provider（Kiro/Devin/Modal/Bifrost）默认端点与凭据门控
import {
  getOmpProviderDefinition,
  resolveOmpProviderBaseUrlForVendor,
} from '../../aiHelper/ai/provider/omp/registry';
import { evaluateOmpProviderCredential } from '../../aiHelper/ai/provider/omp/credentialGate';
import {
  createAntigravityOAuthFetch,
  createClaudeOAuthFetch,
  isClaudeOAuthAccessToken,
  rebindClaudeOAuthRequestBodyIdentity,
} from './oauthRequestAdapter';
// info 请求体压缩（能力位声明 + provider 自身端点驱动，代理拒绝自动未压缩重发）
import { wrapFetchForRequestCompression } from './requestCompressionFetch';
// info provider 原生文件占位 URL → Anthropic file_id 请求体改写（无占位时零改动直通）
import { createProviderFileReferenceFetch } from './providerFileReferenceCore';
// info LLM 连接预热（模型就绪后后台探活，复用连接池跳过建连握手）
import { prewarmConnectionInBackground } from './connectionPrewarmCore';
// info Anthropic 接口版本覆盖（opt-in；未配置零注入保持 SDK 内置缺省）
import { buildAnthropicApiVersionHeaders } from './anthropicApiVersionCore';
// info provider 级停用断言 + 会话亲和头（仅支持端点注入）
import { assertProviderEnabled } from './providerPolicyCore';
import { buildSessionAffinityHeaders } from './sessionAffinityCore';
// info Gemini 请求整形三轴（采样省略 / 输出上限固定；缺省不接管）
import {
  hasGoogleRequestBodyShaping,
  resolveGoogleRequestShapingAxes,
} from '../compat/googleRequestShapingCore';
import { createGoogleRequestBodyShapingFetch } from './googleRequestBodyShapingFetch';
// info Gemini 分段长解码续接：流式响应在 CONTINUATION 令牌处拼接后续段
import { createGoogleContinuationFetch } from './googleContinuationFetch';

// info 厂商默认 baseUrl（当 ProviderDefinition 无配置时作为回退）
const VENDOR_DEFAULT_BASE_URLS: Record<string, string> = {
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
  deepseek: 'https://api.deepseek.com/v1',
  zhipu: 'https://open.bigmodel.cn/api/paas/v4',
  zai: 'https://open.bigmodel.cn/api/paas/v4',
  moonshot: 'https://api.moonshot.cn/v1',
  siliconflow: 'https://api.siliconflow.cn/v1',
  ark: 'https://ark.cn-beijing.volces.com/api/v3',
  openrouter: 'https://openrouter.ai/api/v1',
  minimax: 'https://api.minimax.chat/v1',
  ollama: 'http://localhost:11434/v1',
  custom: 'https://api.openai.com/v1',
};

// info 端点回退链：用户配置 → ProviderDefinition → 厂商默认 → 通用 OpenAI
function resolveBaseUrlWithFallback(
  baseUrl: string | undefined,
  vendorId: string,
): string {
  // info 1. 用户配置的端点（已从账户设置中解析）
  if (baseUrl) return baseUrl;

  // info 2. ProviderDefinition 的后端配置
  const backendConfig = getProviderBackendConfig(vendorId);
  if (backendConfig?.baseUrl) return backendConfig.baseUrl;

  // info 2.5 OMP 新增 Provider 定义端点（环境变量 / 区域模板 / 默认端点）
  const ompBaseUrl = resolveOmpProviderBaseUrlForVendor(vendorId);
  if (ompBaseUrl) return ompBaseUrl;

  // info 3. 厂商已知默认端点
  const vendorDefault = VENDOR_DEFAULT_BASE_URLS[vendorId];
  if (vendorDefault) return vendorDefault;

  // info 4. 通用 OpenAI 兼容端点
  return 'https://api.openai.com/v1';
}

// info Anthropic baseURL 规范化：@ai-sdk/anthropic 在 baseURL 后拼 /messages，
// info baseURL 必须含版本段（官方为 https://api.anthropic.com/v1）；裸域名会打到
// info 网关 SPA 首页得到 200+HTML，SDK 表现为流立即结束且无 finish chunk（静默失败）
function resolveAnthropicBaseUrl(
  baseUrl: string | undefined,
  vendorId: string,
): string {
  const resolved = resolveBaseUrlWithFallback(baseUrl, vendorId);
  const trimmed = resolved.replace(/\/+$/, '');
  // info 已含版本段（/v1、/v1beta 等）或显式 /messages 路径 → 原样保留
  if (/\/v\d+([a-z.]*)?(\/|$)/.test(trimmed)) return trimmed;
  if (/\/messages(\/|$)/.test(trimmed)) return trimmed;
  return `${trimmed}/v1`;
}

// info EmbeddingModel 联合类型
type AnyEmbeddingModel = EmbeddingModelV2<string> | EmbeddingModelV3;

// info Anthropic/Google SDK 路径建连重试（withLlmTransportRetry 统一兜底；
// info native 路径已在 fetchWithTransportRetry 覆盖内，SDK 路径此前仅有 AI SDK 默认 maxReties 且无 Retry-After 感知）
// info 末参 fetch 用 customFetch（Electron net.fetch）：SDK 双协议与 OAuth 流量统一走 Chromium 网络栈继承系统代理，
// info 修复系统代理环境下 OpenAI 系协议可用而 Claude/Gemini 直连失败的割裂
// info proxyUrl 存在（专项 F）→ base fetch 切换为 per-provider 代理 fetch（惰性解析 + 缓存，失败回退 customFetch）
function createSdkRetryFetch(
  label: string,
  proxyUrl?: string,
  proxyNoProxy?: string[],
  providerId?: string,
  apiKeys?: readonly string[],
  rotationReclaimPrimaryKey?: boolean,
  useSystemProxy?: boolean,
  rotationBodyRewrite?: (body: string, fromKey: string, toKey: string) => string,
): typeof fetch {
  // info per-provider 代理 fetch 惰性解析（Promise 复用，重复请求零重建开销）
  const hasProxy = Boolean(proxyUrl?.trim());
  const proxyFetchPromise = hasProxy
    ? resolveProxyFetch(proxyUrl, proxyNoProxy)
    : null;
  // info 未配置模型代理：默认直连；用户开启跟随系统代理时用默认会话 fetch
  const directFetch = useSystemProxy ? systemProxyFetch : customFetch;
  const retryFetch = (async (
    url: string | URL | globalThis.Request,
    init?: RequestInit,
  ) => {
    const rawFetch =
      (hasProxy ? await proxyFetchPromise : null) ?? directFetch;
    // info 多凭据轮转：凭据失败时在同端点账户间切换（单 Key 时原样透传）
    const baseFetch =
      providerId && apiKeys && apiKeys.length > 1
        ? withAuthKeyRotation(providerId, apiKeys, rawFetch as typeof fetch, {
            // info 主 Key 回收（opt-in）：主账户排名胜出时允许轮转点，默认关闭保持粘性
            ...(rotationReclaimPrimaryKey ? { reclaimPrimaryKey: true } : {}),
            // info 轮换时把请求体身份重绑到实际服务账户，缓存断点（会话）保持不变
            ...(rotationBodyRewrite ? { rewriteBodyOnAccountSwitch: rotationBodyRewrite } : {}),
          })
        : rawFetch;
    return fetchWithTransportRetry(
      label,
      typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url,
      init ?? {},
      baseFetch,
    );
  }) as unknown as typeof fetch;
  // info provider 并发闸门：名额覆盖响应体消费全程（未配置上限时原样返回）
  return providerId
    ? (withProviderConcurrencyFetch(providerId, retryFetch) as typeof fetch)
    : retryFetch;
}

// info 根据 apiProtocol 创建对应的 LanguageModelV3 实例
// info 策略：专用包优先（如智谱→zhipu-ai-provider），找不到则降级到 OpenAI 兼容包
// info traceContext 可选 — 当提供时，native model 路径会包装 fetch 生成 http.request span
// info Anthropic/Google SDK 路径暂不支持 traceContext（依赖 SDK 内部 fetch 实现）
export function createLanguageModel(
  config: AIAssistantRuntimeConfig,
  traceContext?: NativeModelTraceContext,
): LanguageModelV3 {
  // info cordis 插件模型改派（plm-* 会话路由）：生成请求经 ctx.llm.stream 转插件 adapter，
  //      占位的 baseUrl/apiKey/apiProtocol 不参与请求（策略断言同样不适用插件路由）
  if (config.cordisRoute) {
    return createCordisLanguageModel(
      config.cordisRoute.provider,
      config.modelId,
      config.cordisRoute.providerDisplayName,
    );
  }
  const { apiProtocol, apiKey, baseUrl, modelId, headers, vendorId, apiKeys } = config;
  // info 请求前统一策略断言：停用 provider 直接返回可读原因，不发网络请求
  assertProviderEnabled(config.providerKey, [config.accountId, config.vendorId]);
  // info 新 Provider 凭据门控：无可用凭据直接给出可读错误，禁止发无意义请求
  const ompDefinition = getOmpProviderDefinition(vendorId);
  if (ompDefinition) {
    const credential = evaluateOmpProviderCredential({
      definition: ompDefinition,
      source: apiKey ? { apiKey } : {},
    });
    if (credential.status !== 'ready') {
      throw new Error(
        `[AiRuntimeCore] ${ompDefinition.name} 缺少可用凭据（${credential.reason ?? 'missing_credentials'}），请先完成登录或配置 API Key`,
      );
    }
  }
  const compatContext =
    config.compatContext ?? createProviderCompatContext(config);

  switch (apiProtocol) {
    case 'anthropic-messages': {
      const resolvedBaseUrl = resolveAnthropicBaseUrl(baseUrl, vendorId);
      // info claude OAuth 请求形态检测：
      // info OAuth token 走 Bearer + OAuth beta 标志 + ?beta=true 查询（fetch 层改写），
      // info 标准 API Key 保持原 x-api-key 形态不变
      const oauthToken =
        config.oauthAuth?.provider === 'claude'
          ? config.oauthAuth.accessToken
          : isClaudeOAuthAccessToken(apiKey)
            ? apiKey
            : '';
      // info 调试开关：YUNA_DEBUG_ANTHROPIC_FETCH=1 时包装 fetch，dump 4xx 响应对应的请求体
      // info 用于定位网关 400（如 missing *.text 参数）的具体消息 block 形态；生产默认关闭零开销
      // info Bun 类型污染全局 fetch（preconnect 缺失），用宽松签名 + 断言绕开
      const debugFetch =
        process.env.YUNA_DEBUG_ANTHROPIC_FETCH === '1'
          ? (async (input: string | URL | globalThis.Request, init?: RequestInit): Promise<Response> => {
              const res = await fetch(input, init);
              if (!res.ok) {
                const bodyText = typeof init?.body === 'string' ? init.body : '';
                const messages = (() => {
                  try {
                    const parsed = JSON.parse(bodyText) as { messages?: unknown[] };
                    return parsed.messages ?? [];
                  } catch {
                    return [];
                  }
                })();
                aiLogger.error(
                  `[modelFactory][anthropic-debug] HTTP ${res.status} url=${String(input)}\n` +
                    `messagesDump=${JSON.stringify(messages, null, 2).slice(0, 8000)}`,
                );
              }
              return res;
            }) as unknown as typeof fetch
          : undefined;
      // info Claude 4.5 reasoning + native function-calling 场景官方 API 要求 interleaved-thinking 标志，
      // info 缺头会被官方端点 400 或网关降级；IDE 对话全量开启工具集，按模型判定注入
      const betaFlags = addAnthropicHeaders(
        undefined,
        modelId,
        { id: vendorId || 'anthropic' },
      );
      // info 传输层 fetch：OAuth 场景请求形态改写在内层（压缩层置于其外，
      // info 保证改写器看到未压缩字节）；调试 dump 场景不压缩（dump 需见原始 body）
      // info 内层重试/fetch 先做 provider 文件占位 URL 改写，再交给压缩层（压缩作用于改写后的请求体）
      const anthropicRetryFetch = oauthToken
        ? createClaudeOAuthFetch(
            createSdkRetryFetch(
              'AnthropicSDK-OAuth',
              config.proxyUrl,
              config.proxyNoProxy,
              vendorId || 'anthropic',
              apiKeys,
              config.rotationReclaimPrimaryKey === true,
              config.useSystemProxy === true,
              // info 轮换后重绑请求体身份：仅更换账户维度，保留会话维度
              (body, _fromKey, toKey) =>
                rebindClaudeOAuthRequestBodyIdentity(body, toKey, config.sessionAffinityId),
            ),
            // info OAuth 身份按会话稳定派生，避免每请求随机漂移导致缓存断点失效
            { sessionId: () => config.sessionAffinityId },
          )
        : createSdkRetryFetch(
            'AnthropicSDK',
            config.proxyUrl,
            config.proxyNoProxy,
            vendorId || 'anthropic',
            apiKeys,
            config.rotationReclaimPrimaryKey === true,
            config.useSystemProxy === true,
          );
      const anthropicSdkFetch = debugFetch
        ? createProviderFileReferenceFetch(debugFetch, {
            providerVendorId: vendorId || 'anthropic',
          })
        : createProviderFileReferenceFetch(
            wrapFetchForRequestCompression(anthropicRetryFetch, {
              vendorId: vendorId || 'anthropic',
              capabilities: config.capabilities,
              label: 'AnthropicSDK',
            }),
            { providerVendorId: vendorId || 'anthropic' },
          );
      // info Anthropic message-threads（opt-in，缺省关闭）：在 fetch 边界改写线上请求，
      // info 关闭或无会话键时返回原 fetch（请求体零改变）
      // info 会话链按角色/provider/model 分桶，主轮与子代理/判官共用会话 id 时互不覆盖
      const anthropicThreadKey = buildAnthropicThreadKey({
        sessionAffinityId: config.sessionAffinityId,
        role: config.sessionAffinityRole,
        providerKey: config.providerKey,
        modelRef: config.modelRef,
      });
      const anthropicFetch = withAnthropicMessageThreads({
        baseFetch: anthropicSdkFetch as unknown as typeof fetch,
        ...(anthropicThreadKey ? { threadKey: anthropicThreadKey } : {}),
        store: createAnthropicThreadChainStore(),
        config: resolveAnthropicMessageThreadsConfig({
          overrides: config.transportOverrides?.anthropicMessageThreads,
        }),
        // info Claude OAuth（Claude Code 形态）续发仍需携带 system/tools，避免服务端 400
        resendSystemAndTools: Boolean(oauthToken),
      });
      // info 一次性记忆调用声明 cacheRetention none 时，本分支通过不注入 cache_control 体现，无需改写请求
      const anthropic = createAnthropic({
        apiKey,
        baseURL: resolvedBaseUrl,
        headers: {
          ...headers,
          ...(betaFlags.length > 0 ? { 'anthropic-beta': betaFlags.join(',') } : {}),
          // info 版本覆盖（opt-in）：摊开序在 SDK 内置 anthropic-version 之后，配置时覆盖、未配置零注入；
          // info 非官方兼容端点恒回退缺省（避免新版本被各部署放行节奏拒绝）
          ...buildAnthropicApiVersionHeaders(config.anthropicApiVersion, resolvedBaseUrl),
        },
        // info 建连重试兜底（SDK 路径此前无传输层重试）；OAuth 时外层再包 claude OAuth 请求形态改写；
        // info 调试 dump 内层复用相同重试 fetch；proxyUrl 存在时走 per-provider 代理（专项 F）
        fetch: anthropicFetch,
      });
      // info 官方端点后台预热连接（fire-and-forget；未声明预热能力时内部零网络行为）
      void prewarmConnectionInBackground({
        vendorId: vendorId || 'anthropic',
        capabilities: config.capabilities,
        url: resolvedBaseUrl,
        proxyUrl: config.proxyUrl,
        proxyNoProxy: config.proxyNoProxy,
      });
      // info 套思考回放护栏（签名卫生与 400 自恢复仅 Anthropic 路径需要）
      // info 传入 resolvedBaseUrl 作为端点身份并入闩锁键（换端点自然分新键）
      return withThinkingReplayGuard(
        anthropic(modelId) as unknown as LanguageModelV3,
        resolvedBaseUrl,
      );
    }

    case 'google-gemini': {
      // info antigravity OAuth：标准 Gemini 请求重包装为 Cloud Code Assist 信封协议
      // info（v1internal 端点 + {model,project,request} 信封；响应为标准 Gemini SSE 透传）
      const antigravityOauth =
        config.oauthAuth?.provider === 'antigravity' ? config.oauthAuth : null;
      // info 请求整形三轴：仅显式开启时接管出站 JSON，缺省直接使用重试 fetch（零变化）
      const googleAxes = resolveGoogleRequestShapingAxes(config.capabilities);
      const googleBaseFetch = antigravityOauth
        ? createAntigravityOAuthFetch({
            modelId,
            projectId: antigravityOauth.projectId ?? '',
            accessToken: antigravityOauth.accessToken,
            baseFetch: createSdkRetryFetch(
              'GeminiSDK-OAuth',
              config.proxyUrl,
              config.proxyNoProxy,
              vendorId || 'gemini',
              apiKeys,
              config.rotationReclaimPrimaryKey === true,
              config.useSystemProxy === true,
            ),
          })
        : createSdkRetryFetch(
            'GeminiSDK',
            config.proxyUrl,
            config.proxyNoProxy,
            vendorId || 'gemini',
            apiKeys,
            config.rotationReclaimPrimaryKey === true,
            config.useSystemProxy === true,
          );
      // info 整形层置于信封/重试层之外：先改写标准 Gemini 请求体，再交给它们发送
      const googleFetch = hasGoogleRequestBodyShaping(googleAxes)
        ? createGoogleRequestBodyShapingFetch({
            baseFetch: googleBaseFetch,
            axes: googleAxes,
            ...(config.capabilities?.maxOutputTokens !== undefined
              ? { modelMaxOutputTokens: config.capabilities.maxOutputTokens }
              : {}),
          })
        : googleBaseFetch;
      // info 远端图片引用被 provider 拒绝时还原内联 base64 重发（Google 仅涉及 URL 引用）
      // info 续段包装在最外层：首段与续段请求都经过引用改写与请求体整形
      const googleReferenceFetch = createGoogleContinuationFetch({
        baseFetch: createProviderFileReferenceFetch(
          googleFetch as unknown as typeof fetch,
          { providerVendorId: vendorId || 'gemini' },
        ) as unknown as typeof fetch,
      });
      const google = createGoogleGenerativeAI({
        apiKey,
        baseURL: baseUrl || undefined,
        headers,
        fetch: googleReferenceFetch as unknown as typeof googleFetch,
      });
      return google(modelId) as unknown as LanguageModelV3;
    }

    case 'openai-responses': {
      // info 端点规范化：裸域名/无版本段自动补 /v1（如 https://opencode.ai/zen/go → /v1/responses），
      // info 已含版本段或显式 /responses 路径原样保留（用户自拼完整路径优先）；
      // info codex OAuth 后端固定路径豁免（补 /v1 会 404），由 oauthAuth 标记透传判定
      const resolvedBaseUrl = resolveResponsesBaseUrl(
        resolveBaseUrlWithFallback(baseUrl, vendorId),
        { oauthProvider: config.oauthAuth?.provider },
      );

      // info opencode Go 网关强制 x-opencode-session 头（缺失返回 MissingSessionID）：
      // info 按厂商/端点判定后自动注入；用户 headers（身份预设 opencode / 手动配置）中
      // info 已显式携带同名字段时以用户值为准（置于 spread 后位覆盖自动注入）
      const opencodeSessionHeaders = isOpencodeGatewayVendor(vendorId, resolvedBaseUrl)
        ? buildOpencodeSessionHeaders(config.sessionAffinityId, true)
        : {};

      aiLogger.info(
        `[AiRuntimeCore] 使用 OpenAI Responses provider: vendor=${vendorId || 'openai'}, model=${modelId}, baseUrl=${resolvedBaseUrl}`,
      );

      return createOpenAIResponsesLanguageModel({
        modelId,
        apiKey,
        ...(apiKeys ? { apiKeys } : {}),
        // info 主 Key 回收（opt-in）：账户声明开启时透传给鉴权轮转层
        ...(config.rotationReclaimPrimaryKey === true
          ? { rotationReclaimPrimaryKey: true }
          : {}),
        baseUrl: resolvedBaseUrl,
        headers: { ...opencodeSessionHeaders, ...(headers ?? {}) },
        provider: vendorId || 'openai',
        // info 目录侧能力位透传（supportsTools=false 时 Responses 请求体剥离原生工具）
        capabilities: config.capabilities,
        traceContext,
        proxyUrl: config.proxyUrl,
        proxyNoProxy: config.proxyNoProxy,
        useSystemProxy: config.useSystemProxy,
        // info WebSocket 连接池按会话维度隔离；缺省不启用连接复用
        sessionAffinityId: config.sessionAffinityId,
        // info worker 线程传输开关快照：优先于 worker 内设置存储解析
        ...(config.transportOverrides
          ? { transportOverrides: config.transportOverrides }
          : {}),
      });
    }

    case 'openai-completions':
    default: {
      if (apiProtocol !== 'openai-completions') {
        aiLogger.warn(
          `[AiRuntimeCore] 不支持的协议 "${apiProtocol}"，降级为原生 chat/completions 模式`,
        );
      }

      const resolvedBaseUrl = resolveBaseUrlWithFallback(baseUrl, vendorId);
      // info opencode Go 网关强制 x-opencode-session：completions 与 responses 同口径注入，
      // info 缺少时上游返回 400 MissingSessionID；用户显式 headers 覆盖自动注入
      const opencodeSessionHeaders = isOpencodeGatewayVendor(vendorId, resolvedBaseUrl)
        ? buildOpencodeSessionHeaders(config.sessionAffinityId, true)
        : {};
      // info 会话亲和头：仅对声明支持的端点 + chat completions 注入，缺省不注入
      const sessionAffinityHeaders = buildSessionAffinityHeaders({
        vendorId,
        baseUrl: resolvedBaseUrl,
        apiProtocol,
        sessionId: config.sessionAffinityId,
        // info cacheRetention none 时 buildSessionAffinityHeaders 不下发会话亲和头（一次性调用关闭写缓存）
        ...(config.cacheRetention ? { cacheRetention: config.cacheRetention } : {}),
      });

      aiLogger.info(
        `[AiRuntimeCore] 使用原生 chat/completions provider: vendor=${vendorId || 'openai'}, model=${modelId}, baseUrl=${resolvedBaseUrl}`,
      );

      // info 套思考回放护栏：completions 出口同样可能携带签名块（LiteLLM 类端点转发 Anthropic 历史），
      // info 同模型前缀改写后的失配签名 400 由护栏剥完整性重试（跨模型预剥同 Anthropic 分支）
      // info 传入 resolvedBaseUrl 作为端点身份并入闩锁键（换端点自然分新键）
      return withThinkingReplayGuard(
        createNativeLanguageModel({
          modelId,
          apiKey,
          ...(apiKeys ? { apiKeys } : {}),
          // info 主 Key 回收（opt-in）：账户声明开启时透传给鉴权轮转层
          ...(config.rotationReclaimPrimaryKey === true
            ? { rotationReclaimPrimaryKey: true }
            : {}),
          baseUrl: resolvedBaseUrl,
          headers: { ...opencodeSessionHeaders, ...sessionAffinityHeaders, ...(headers ?? {}) },
          provider: vendorId || 'openai-compatible',
          sessionAffinityId: config.sessionAffinityId,
          compatContext,
          capabilities: config.capabilities,
          traceContext,
          proxyUrl: config.proxyUrl,
          proxyNoProxy: config.proxyNoProxy,
          useSystemProxy: config.useSystemProxy,
          streamIncludeUsage: config.streamIncludeUsage,
        }),
        resolvedBaseUrl,
      );
    }
  }
}

// info 根据 apiProtocol 创建对应的 EmbeddingModel 实例
// info 用于知识库向量搜索等场景，生成文本的向量嵌入
export function createEmbeddingModel(
  config: AIAssistantRuntimeConfig,
): AnyEmbeddingModel {
  const { apiProtocol, apiKey, baseUrl, modelId, headers, vendorId, apiKeys } = config;

  switch (apiProtocol) {
    // info Google Gemini 原生的 text-embedding 接口
    case 'google-gemini': {
      const google = createGoogleGenerativeAI({
        apiKey,
        baseURL: baseUrl || undefined,
        headers,
      });
      return google.textEmbeddingModel(modelId) as EmbeddingModelV3;
    }

    // info Anthropic / OpenAI Responses 不支持原生 embedding，降级到 OpenAI 兼容模式
    // info 所有非 openai-completions 的协议都统一走 OpenAI embedding
    case 'anthropic-messages':
    // falls through
    case 'openai-responses':
    // falls through
    case 'openai-completions':
    default: {
      if (apiProtocol !== 'openai-completions') {
        aiLogger.warn(
          `[modelFactory] 协议 "${apiProtocol}" 不支持原生 embedding，降级为 OpenAI 兼容 embedding`,
        );
      }

      // info 使用 @ai-sdk/openai 创建 embedding 模型（端点回退链与 createLanguageModel 一致）
      const resolvedBaseUrl = resolveBaseUrlWithFallback(baseUrl, vendorId);

      const openai = createOpenAI({
        apiKey,
        baseURL: resolvedBaseUrl,
        headers,
        // info 建连重试 + 响应头超时兜底（采用主链路 fetchWithTransportRetry 防护，此前仅 SDK 默认行为）
        // info proxyUrl 存在时走 per-provider 代理（专项 F）
        fetch: createSdkRetryFetch(
          'EmbeddingSDK',
          config.proxyUrl,
          config.proxyNoProxy,
          vendorId || 'openai',
          apiKeys,
          config.rotationReclaimPrimaryKey === true,
          config.useSystemProxy === true,
        ),
      });
      return openai.embedding(modelId) as unknown as EmbeddingModelV2<string>;
    }
  }
}

// info 通用 OpenAI 兼容 Rerank 模型实现
// info 发送 POST /rerank 请求，遵循 Jina / Cohere 等厂商的兼容格式
class OpenAICompatibleRerankingModel implements RerankingModelV3 {
  readonly specificationVersion = 'v3';
  readonly modelId: string;
  readonly provider: string;

  private readonly baseURL: string;
  private readonly apiKey?: string;
  private readonly headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（专项 F）：存在时请求走专用代理 fetch
  private readonly proxyUrl?: string;
  // info 代理绕过规则（proxyUrl 存在时生效：命中规则的目标直连不走代理）
  private readonly proxyNoProxy?: string[];
  // info 未配置模型代理时是否跟随系统代理（缺省 false → 强制直连）
  private readonly useSystemProxy: boolean;

  constructor(
    modelId: string,
    config: {
      provider: string;
      baseURL: string;
      apiKey?: string;
      headers?: Record<string, string>;
      proxyUrl?: string;
      proxyNoProxy?: string[];
      useSystemProxy?: boolean;
    },
  ) {
    this.modelId = modelId;
    this.provider = config.provider;
    this.baseURL = config.baseURL.replace(/\/+$/, '');
    this.apiKey = config.apiKey;
    this.headers = config.headers;
    this.proxyUrl = config.proxyUrl;
    this.proxyNoProxy = config.proxyNoProxy;
    this.useSystemProxy = config.useSystemProxy === true;
  }

  async doRerank(
    options: RerankingModelV3CallOptions,
  ): Promise<{
    ranking: Array<{ index: number; relevanceScore: number }>;
    providerMetadata?: SharedV3ProviderMetadata;
    warnings?: SharedV3Warning[];
    response?: { id?: string; timestamp?: Date; modelId?: string; headers?: SharedV3Headers; body?: unknown };
  }> {
    const { documents, query, topN, abortSignal, headers: extraHeaders } = options;

    // info 传输重试包装（采用主链路防护）：网络异常/429/5xx 指数退避；abort 时立即中断；
    // info fetch 走 customFetch（Electron net.fetch）继承系统代理；proxyUrl 存在时切换 per-provider 代理 fetch
    const proxyFetchPromise = this.proxyUrl?.trim()
      ? resolveProxyFetch(this.proxyUrl, this.proxyNoProxy)
      : null;
    // info 未配置模型代理：默认直连；用户开启跟随系统代理时用默认会话 fetch
    const directFetch = this.useSystemProxy ? systemProxyFetch : customFetch;
    const response = await withLlmTransportRetry(
      async () => {
        const fetchImpl = (await proxyFetchPromise) ?? directFetch;
        return fetchImpl(`${this.baseURL}/rerank`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
            ...this.headers,
            ...(extraHeaders as Record<string, string>),
          },
          body: JSON.stringify({
            model: this.modelId,
            query,
            documents:
              documents.type === 'text'
                ? documents.values
                : documents.values.map((v) => JSON.stringify(v)),
            top_n: topN,
          }),
          signal: abortSignal,
        });
      },
      { signal: abortSignal },
    );

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      // info status 挂载错误对象：外层 isRetryableTransportError/分类层据此识别可重试（5xx/429）
      throw Object.assign(
        new Error(
          `Rerank API 请求失败: ${response.status} ${response.statusText}${errorBody ? ` - ${errorBody}` : ''}`,
        ),
        { status: response.status },
      );
    }

    const data = (await response.json()) as {
      results?: Array<{ index: number; relevance_score: number }>;
    };
    const results = data.results ?? [];

    return {
      ranking: results.map((r) => ({
        index: r.index,
        relevanceScore: r.relevance_score,
      })),
      response: {
        headers: Object.fromEntries(response.headers.entries()),
      },
    };
  }
}

// info 根据配置创建 Rerank 模型实例
// info 用于知识库精排等场景，对检索结果进行语义相关性重排序
export function createRerankModel(
  config: AIAssistantRuntimeConfig,
): RerankingModelV3 {
  const { apiKey, baseUrl, modelId, headers, vendorId } = config;

  // info Cohere 专用 rerank（使用官方 SDK）
  if (vendorId === 'cohere') {
    const cohere = createCohere({
      apiKey,
      baseURL: baseUrl || undefined,
      headers,
    });
    return cohere.rerankingModel(modelId) as unknown as RerankingModelV3;
  }

  // info 通用 OpenAI 兼容 rerank（Jina / Cohere 兼容模式等）
  const resolvedBaseUrl = resolveBaseUrlWithFallback(baseUrl, vendorId || 'custom');

  return new OpenAICompatibleRerankingModel(modelId, {
    provider: `${vendorId || 'openai-compatible'}.rerank`,
    baseURL: resolvedBaseUrl,
    apiKey,
    headers,
    proxyUrl: config.proxyUrl,
    proxyNoProxy: config.proxyNoProxy,
    useSystemProxy: config.useSystemProxy,
  });
}
