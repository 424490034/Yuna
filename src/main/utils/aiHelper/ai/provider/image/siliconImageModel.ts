// info Silicon 图像 provider 适配
// info 一个类覆盖所有 Silicon 图像模型（Kolors、Qwen-Image、SDXL、FLUX-on-silicon、Z-Image 等）
// info 它们 POST 同一端点、同一 body 形态；仅各模型支持的字段集不同
// info registry 的 imageGeneration.supports 决定表单收集哪些字段，多余字段被 vendor 静默忽略

import {
  APICallError,
  type ImageModelV3,
  type ImageModelV3CallOptions,
  type SharedV3Warning,
} from '@ai-sdk/provider';
import {
  combineHeaders,
  type FetchFunction,
  removeUndefinedEntries,
} from '@ai-sdk/provider-utils';

import { fileToDataUrl } from './transportUtils';

// info Silicon 图像模型配置
export interface SiliconImageModelConfig {
  // info Provider 名称（用于 providerOptions 键）
  provider: string;
  // info URL 构造器
  url: (options: { modelId: string; path: string }) => string;
  // info 请求头构造器
  headers: () => Record<string, string | undefined>;
  // info 自定义 fetch 函数（可选）
  fetch?: FetchFunction;
  // info 内部钩子（测试用）
  _internal?: {
    currentDate?: () => Date;
  };
}

// info 单张图片的响应条目形态
type ImageItem = { url?: string; b64_json?: string };

// info 图像响应 body 形态（兼容 images 与 data 两种字段）
type ImageResponseBody = {
  images?: ImageItem[];
  data?: ImageItem[];
};

// info Silicon 图像模型实现 ImageModelV3 接口
export class SiliconImageModel implements ImageModelV3 {
  // info 规范版本
  readonly specificationVersion = 'v3';
  // info Kolors 批次上限 4，Qwen 系列单图；交由 SDK 在 n>1 时 fan-out
  readonly maxImagesPerCall = 4;

  // info Provider 名称读取器
  get provider(): string {
    return this.config.provider;
  }

  // info 构造函数
  constructor(
    readonly modelId: string,
    private readonly config: SiliconImageModelConfig,
  ) {}

  // info 执行图像生成 — 构造 body、发起 POST、解析响应
  async doGenerate(
    options: ImageModelV3CallOptions,
  ): Promise<Awaited<ReturnType<ImageModelV3['doGenerate']>>> {
    const {
      prompt,
      n,
      size,
      seed,
      aspectRatio,
      providerOptions,
      headers,
      abortSignal,
      files,
      mask,
    } = options;
    const warnings: SharedV3Warning[] = [];

    // info SiliconFlow 使用 image_size（WxH），忽略 aspectRatio
    if (aspectRatio != null) {
      warnings.push({
        type: 'unsupported',
        feature: 'aspectRatio',
        details: 'SiliconFlow uses `image_size` (WxH); aspectRatio is ignored.',
      });
    }
    // info SiliconFlow 不支持蒙版
    if (mask != null) {
      warnings.push({ type: 'unsupported', feature: 'mask' });
    }

    // info 从 providerOptions.silicon 或 providerOptions.openai 提取参数包
    const bag = (providerOptions?.silicon ?? providerOptions?.openai ?? {}) as Record<
      string,
      unknown
    >;

    // info 构造请求 body
    const body: Record<string, unknown> = {
      model: this.modelId,
      prompt: prompt ?? '',
    };
    if (size) body.image_size = size;
    if (typeof n === 'number' && n > 1) body.batch_size = n;

    // info seed：优先 options.seed，其次 bag.seed（数字或数字字符串）
    if (typeof seed === 'number') {
      body.seed = seed;
    } else if (typeof bag.seed === 'number') {
      body.seed = bag.seed;
    } else if (
      typeof bag.seed === 'string' &&
      /^-?\d+$/.test(bag.seed.trim())
    ) {
      body.seed = Number(bag.seed.trim());
    }

    // info 透传可选参数（非空非空字符串）
    for (const key of [
      'negative_prompt',
      'num_inference_steps',
      'guidance_scale',
      'cfg',
      'prompt_enhancement',
    ] as const) {
      const value = bag[key];
      if (value !== undefined && value !== '' && value !== null) {
        body[key] = value;
      }
    }

    // info Qwen-Image-Edit 接受最多 3 张输入图（image/image2/image3）
    // info 对仅接受 image 的模型多发字段无害，vendor 忽略未知字段
    if (files && files.length > 0) {
      const slots = ['image', 'image2', 'image3'] as const;
      for (let i = 0; i < Math.min(files.length, slots.length); i++) {
        body[slots[i]] = fileToDataUrl(files[i]);
      }
    }

    // info 发起 POST 请求
    const url = this.config.url({
      path: '/images/generations',
      modelId: this.modelId,
    });
    const fetchFn = this.config.fetch ?? globalThis.fetch;
    const response = await fetchFn(url, {
      method: 'POST',
      headers: removeUndefinedEntries(
        combineHeaders(this.config.headers(), headers, {
          'Content-Type': 'application/json',
        }),
      ),
      body: JSON.stringify(body),
      signal: abortSignal,
    });

    // info 收集响应头
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });
    const responseBody = await response.text();

    // info 非 2xx 抛 APICallError
    if (!response.ok) {
      throw new APICallError({
        message: responseBody || response.statusText,
        url,
        requestBodyValues: body,
        statusCode: response.status,
        responseHeaders,
        responseBody,
      });
    }

    // info 解析 JSON
    let parsed: ImageResponseBody;
    try {
      parsed = JSON.parse(responseBody) as ImageResponseBody;
    } catch (cause) {
      throw new APICallError({
        message: 'Invalid JSON response from SiliconFlow',
        cause,
        url,
        requestBodyValues: body,
        statusCode: response.status,
        responseHeaders,
        responseBody,
      });
    }

    // info 提取图片 URL 或 b64_json
    const items = parsed.images ?? parsed.data ?? [];
    const images: string[] = items.flatMap((item) => {
      if (typeof item.b64_json === 'string') return [item.b64_json];
      if (typeof item.url === 'string') return [item.url];
      return [];
    });

    return {
      images,
      warnings,
      response: {
        timestamp: this.config._internal?.currentDate?.() ?? new Date(),
        modelId: this.modelId,
        headers: responseHeaders,
      },
    };
  }
}

// info 工厂函数：创建 SiliconImageModel 实例
export function createSiliconImageModel(
  modelId: string,
  config: SiliconImageModelConfig,
): SiliconImageModel {
  return new SiliconImageModel(modelId, config);
}
