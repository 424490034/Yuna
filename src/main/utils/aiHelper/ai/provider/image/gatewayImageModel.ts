// info Gateway 图像 provider 适配
// info 将 Gateway 的 LanguageModelV3 包装为 ImageModelV3
// info 通过 language API 的 responseModalities: ['IMAGE'] 驱动 Gemini 图像生成
// info Gateway 的 /image-model 路由不接受 Gemini "chat 出图" 模型，需走 language API

import type {
  ImageModelV3,
  ImageModelV3CallOptions,
  JSONValue,
  LanguageModelV3,
} from '@ai-sdk/provider';
import { convertToBase64 } from '@ai-sdk/provider-utils';

// info Gateway Gemini 图像 Provider 标识
const GATEWAY_GOOGLE_IMAGE_PROVIDER = 'gateway.google.image' as const;

// info 判断是否为 Gateway Gemini 图像模型
// info 剥离可选的 google/ 路由前缀后，匹配 gemini- 且包含 image 段的模型 ID
// info imagen-* 是原生图像模型，Gateway 原生支持，不走此适配
export function isGatewayGeminiImageModel(modelId: string): boolean {
  const normalized = modelId.replace(/^google\//i, '').toLowerCase();

  return normalized.startsWith('gemini-') && normalized.includes('image');
}

// info 将 Gateway 的 LanguageModelV3 包装为 ImageModelV3
// info 通过 language API 的 responseModalities: ['IMAGE'] 驱动图像生成
export function createGatewayGeminiImageModel(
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
      const {
        prompt,
        n,
        size,
        aspectRatio,
        seed,
        files,
        mask,
        providerOptions,
        headers,
        abortSignal,
      } = options;
      const warnings: Awaited<
        ReturnType<ImageModelV3['doGenerate']>
      >['warnings'] = [];

      // info Gemini 通过全图 prompt 编辑，不支持蒙版（与 @ai-sdk/google 行为一致）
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

      // info size 不支持，应使用 aspectRatio
      if (size != null) {
        warnings.push({
          type: 'unsupported',
          feature: 'size',
          details: '此模型不支持 size 参数，请使用 aspectRatio',
        });
      }

      // info 构建用户消息内容：文本提示 + 输入图像（编辑支持）
      const userContent: Array<
        | { type: 'text'; text: string }
        | { type: 'file'; data: string | Uint8Array | URL; mediaType: string }
      > = [];

      if (prompt != null) {
        userContent.push({ type: 'text', text: prompt });
      }

      if (files != null) {
        for (const file of files) {
          if (file.type === 'url') {
            userContent.push({
              type: 'file',
              data: new URL(file.url),
              mediaType: 'image/*',
            });
          } else {
            userContent.push({
              type: 'file',
              data:
                typeof file.data === 'string'
                  ? file.data
                  : new Uint8Array(file.data),
              mediaType: file.mediaType,
            });
          }
        }
      }

      // info 仅增强 google 命名空间，保留其他 caller option（gateway 路由等）不变
      // info 深合并 imageConfig，保留既有 imageSize，叠加 aspectRatio
      const existingGoogle = (providerOptions?.google ?? {}) as Record<
        string,
        JSONValue
      >;
      const existingImageConfig = (existingGoogle.imageConfig ?? {}) as Record<
        string,
        JSONValue
      >;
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

      // info 从返回内容中提取图像（file part 且 mediaType 为 image/*）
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
