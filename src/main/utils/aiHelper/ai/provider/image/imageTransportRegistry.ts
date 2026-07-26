// info 图像传输注册表
// info 按 AI SDK provider ID 解析可轮询的图像 transport
// info 由 image-generation job handler 在重启恢复后重建 transport（基于持久化的 uniqueModelId）
// info build*Transport helper 是与各 provider factory 共享的唯一真相来源

import type { ImageGenerationTransport } from './imageGenerationModel';

// info Transport 解析器签名 — 接收 modelId 与 providerSettings，返回 transport 或 null
type TransportResolver = (
  modelId: string,
  providerSettings: unknown,
) => ImageGenerationTransport | null;

// info 已注册的解析器映射（按 provider ID 索引）
const RESOLVERS: Record<string, TransportResolver> = {};

// info 注册一个 transport 解析器
// info vendor 注册自己的异步 transport（diffusion 等），非异步 vendor 不注册
export function registerImageTransportResolver(
  aiSdkProviderId: string,
  resolver: TransportResolver,
): void {
  RESOLVERS[aiSdkProviderId] = resolver;
}

// info 解析指定 provider 的图像 transport
// info 返回 null 表示该 provider/model 无 submit/poll transport（保持 in-SDK 路径）
export function resolveImageTransport(
  aiSdkProviderId: string,
  modelId: string,
  providerSettings: unknown,
): ImageGenerationTransport | null {
  const resolver = RESOLVERS[aiSdkProviderId];
  return resolver ? resolver(modelId, providerSettings) : null;
}

// info 清空所有已注册的解析器（测试用）
export function clearImageTransportResolvers(): void {
  for (const key of Object.keys(RESOLVERS)) {
    delete RESOLVERS[key];
  }
}
