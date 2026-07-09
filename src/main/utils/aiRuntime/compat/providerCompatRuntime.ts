import { aiLogger } from '../../logger';
import { resolveProviderCompatHooks } from './providerCompatRegistry';
import type {
  AiRuntimeProviderCompatContext,
  ProviderPrepareExtraParamsContext,
  ProviderResolveThinkingProfileContext,
  ProviderToolCallArgumentsEncoding,
  ProviderWrapRequestBodyContext,
  ProviderWrapResponseStreamContext,
} from './providerCompatTypes';

// info 构建统一日志前缀，便于排查 compat hook 是否命中
function buildCompatLogPrefix(
  compatContext: AiRuntimeProviderCompatContext,
): string {
  return `[ProviderCompat/${compatContext.family}] vendor=${compatContext.vendorId}, model=${compatContext.modelId}`;
}

// info 生成 provider 额外请求参数
export function prepareRuntimeExtraParams(
  ctx: ProviderPrepareExtraParamsContext,
): Record<string, unknown> {
  const hooks = resolveProviderCompatHooks(ctx.compatContext);
  const extraParams = hooks.prepareExtraParams?.(ctx) ?? {};

  if (Object.keys(extraParams).length > 0) {
    aiLogger.info(
      `${buildCompatLogPrefix(ctx.compatContext)} prepareExtraParams keys=[${Object.keys(extraParams).join(', ')}]`,
    );
  }

  return extraParams;
}

// info 对最终请求体做 provider 级包装
export function wrapRuntimeRequestBody(
  ctx: ProviderWrapRequestBodyContext,
): Record<string, unknown> {
  const hooks = resolveProviderCompatHooks(ctx.compatContext);
  return hooks.wrapRequestBody?.(ctx) ?? ctx.body;
}

// info 对基础 SSE 解析流做 provider 级包装
export function wrapRuntimeStream(
  ctx: ProviderWrapResponseStreamContext,
): AsyncIterable<import('@ai-sdk/provider').LanguageModelV3StreamPart> {
  const hooks = resolveProviderCompatHooks(ctx.compatContext);
  return hooks.wrapResponseStream?.(ctx) ?? ctx.stream;
}

// info 解析运行时 thinking 配置，允许 provider 覆盖默认推理力度
export function resolveRuntimeThinkingProfile(
  ctx: ProviderResolveThinkingProfileContext,
): string | undefined {
  const hooks = resolveProviderCompatHooks(ctx.compatContext);
  return hooks.resolveThinkingProfile?.(ctx) ?? ctx.reasoningEffort;
}

// info 解析 tool-call 参数编码策略，供后续 stream/tool-call repair 使用
export function resolveRuntimeToolCallArgumentsEncoding(
  compatContext: AiRuntimeProviderCompatContext,
): ProviderToolCallArgumentsEncoding {
  const hooks = resolveProviderCompatHooks(compatContext);
  return hooks.resolveToolCallArgumentsEncoding?.(compatContext);
}
