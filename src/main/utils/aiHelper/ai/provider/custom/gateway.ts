// info Vercel AI Gateway Provider 包装器
// info 在原生 createGateway 基础上扩展 Gemini 图像模型支持
// info Gemini 图像模型通过 language API 生成图像而非 /image-model 路由

import { type GatewayProvider, type GatewayProviderSettings, createGateway } from '@ai-sdk/gateway';
import type {
  ImageModelV3,
  ImageModelV3CallOptions,
  JSONValue,
  LanguageModelV3,
} from '@ai-sdk/provider';
import { convertToBase64 } from '@ai-sdk/provider-utils';

// info Gateway Gemini 图像 Provider 标识
const GATEWAY_GOOGLE_IMAGE_PROVIDER = 'gateway.google.image' as const;

// info 判断是否为 Gemini 图像模型
// info 匹配 gemini- 前缀且包含 image 段的模型 ID
export function isGatewayGeminiImageModel(modelId: string): boolean {
  const normalized = modelId.replace(/^google\//i, '').toLowerCase();

  return normalized.startsWith('gemini-') && normalized.includes('image');
}

// info 将 Gateway 的 LanguageModelV3 包装为 ImageModelV3
// info 通过 language API 的 responseModalities: ['IMAGE'] 驱动图像生成
function createGatewayGeminiImageModel(
  languageModel: LanguageModelV3,
  modelId: string,
): ImageModelV3 {
  return {
    specificationVersion: 'v3',
    provider: GATEWAY_GOOGLE_IMAGE_PROVIDER,
    modelId,
    // info Gemini 单次调用仅返回一张图像
    maxImagesPerCall: 1,
    async doGenerate(options: ImageModelV3CallOptions) {
      const { prompt, n, size, aspectRatio, seed, files, mask, providerOptions, headers, abortSignal } = options;
      const warnings: Awaited<ReturnType<ImageModelV3['doGenerate']>>['warnings'] = [];

      // info Gemini 不支持蒙版编辑
      if (mask != null) {
        throw new Error('Gemini 图像模型不支持基于蒙版的图像编辑');
      }

      // info 超出单张的请求记录为不支持警告
      if (n != null && n > 1) {
        warnings.push({
          type: 'unsupported',
          feature: 'n',
          details: 'Gemini 图像模型单次调用仅生成一张图像',
        });
      }

      // info size 参数不支持，应使用 aspectRatio
      if (size != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'size',
          details: '此模型不支持 size 参数，请使用 aspectRatio',
        });
      }

      // info 构建用户消息内容：文本提示 + 输入图像
      const userContent: Array<
        { type: 'text'; text: string } | { type: 'file'; data: string | Uint8Array | URL; mediaType: string }
      > = [];

      if (prompt != null) {
        userContent.push({ type: 'text', text: prompt });
      }

      if (files != null) {
        for (const file of files) {
          if (file.type === 'url') {
            userContent.push({ type: 'file', data: new URL(file.url), mediaType: 'image/*' });
          } else {
            userContent.push({
              type: 'file',
              data: typeof file.data === 'string' ? file.data : new Uint8Array(file.data),
              mediaType: file.mediaType,
            });
          }
        }
      }

      // info 合并 google 命名空间下的 providerOptions
      const existingGoogle = (providerOptions?.google ?? {}) as Record<string, JSONValue>;
      const existingImageConfig = (existingGoogle.imageConfig ?? {}) as Record<string, JSONValue>;
      const imageConfig: Record<string, JSONValue> = {
        ...existingImageConfig,
        ...(aspectRatio ? { aspectRatio } : {}),
      };
      const google: Record<string, JSONValue> = {
        ...existingGoogle,
        responseModalities: ['IMAGE'],
        ...(Object.keys(imageConfig).length > 0 ? { imageConfig } : {}),
      };

      // info 调用 language 模型生成图像
      const result = await languageModel.doGenerate({
        prompt: [{ role: 'user', content: userContent }],
        ...(seed != null ? { seed } : {}),
        ...(headers ? { headers } : {}),
        ...(abortSignal ? { abortSignal } : {}),
        providerOptions: { ...providerOptions, google },
      });

      // info 从返回内容中提取图像
      const images: string[] = [];
      for (const part of result.content) {
        if (part.type === 'file' && part.mediaType.startsWith('image/')) {
          images.push(convertToBase64(part.data));
        }
      }

      return {
        images,
        warnings,
        response: {
          timestamp: new Date(),
          modelId,
          headers: result.response?.headers ?? {},
        },
      };
    },
  };
}

// info 创建 Gateway Provider 实例
// info 包装原生 createGateway，覆盖 imageModel 以支持 Gemini 图像模型
export function createGatewayProvider(settings: GatewayProviderSettings = {}): GatewayProvider {
  const provider = createGateway(settings);

  // info 保存原生 imageModel 引用
  const baseImageModel = provider.imageModel.bind(provider);

  // info 覆盖 imageModel：Gemini 图像模型走 language API，其余走原生路由
  const imageModel = (modelId: string): ImageModelV3 =>
    isGatewayGeminiImageModel(modelId)
      ? createGatewayGeminiImageModel(provider.languageModel(modelId), modelId)
      : baseImageModel(modelId);

  // info 同时覆盖 image 别名（@ai-sdk/gateway 在创建时别名指向原 imageModel）
  provider.imageModel = imageModel;
  provider.image = imageModel;

  return provider;
}

export type { GatewayProviderSettings };
