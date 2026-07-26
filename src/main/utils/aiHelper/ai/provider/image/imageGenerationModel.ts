// info ai-sdk ImageModel 抽象层
// info 通过注入 ImageGenerationTransport 实现 submit→optional-poll→return-urls
// info 进度通过 providerOptions[provider].onProgress 透传，取消通过 abortSignal 透传

import type {
  ImageModelV3,
  ImageModelV3CallOptions,
} from '@ai-sdk/provider';

import { createAbortError } from './transportUtils';

// info 图像生成模式（diffusion 等），用于在 transport 与 provider 间传递 per-model 路由信息
export type ImageGenerationMode = 'diffusion' | string;

// info Per-model 路由描述符 — 描述 endpoint、是否同步、模式
// info 由 registry 在主进程从 modes[mode].vendorTransport 推导（非用户参数）
// info 经 job payload / submit input 传递，不走 providerParams 包
export interface ImageTransportDescriptor {
  // info 描述符唯一标识
  id: string;
  // info POST 目标端点
  endpoint: string;
  // info 是否同步（true=submit 一次性返回图片，false=需轮询）
  isSync?: boolean;
  // info 图像生成模式
  mode?: ImageGenerationMode;
}

// info 图像生成 transport 接口 — 各 vendor 通过实现此接口接入
export interface ImageGenerationTransport {
  // info 提交生成任务，返回 taskId（异步）或 imageUrls（同步）
  submit(
    input: ImageGenerationSubmitInput,
  ): Promise<{ taskId?: string; imageUrls?: string[] }>;
  // info 轮询任务进度（异步 transport 需实现）
  // info modelDescriptor 用于重启恢复时在新 transport 实例上重建 per-task 状态
  poll?(
    taskId: string,
    options: {
      signal?: AbortSignal;
      onProgress?: (progress: number) => void;
      modelDescriptor?: ImageTransportDescriptor;
    },
  ): Promise<string[]>;
  // info 取消远端任务（用户中止时调用）
  cancel?(taskId: string): Promise<void>;
}

// info Provider 无关的提交输入载荷（从 AI SDK 调用选项派生）
// info providerParams 携带 provider 特定选项包（含 onProgress 回调，按引用透传）
export interface ImageGenerationSubmitInput {
  // info 模型 ID
  modelId: string;
  // info 提示词
  prompt: string | undefined;
  // info 生成数量
  n: number;
  // info 尺寸（WxH）
  size: `${number}x${number}` | undefined;
  // info 随机种子
  seed: number | undefined;
  // info 输入文件（图像编辑/图生图）
  files: ImageModelV3CallOptions['files'];
  // info 蒙版（局部编辑）
  mask: ImageModelV3CallOptions['mask'];
  // info Per-model 路由描述符（registry 派生，非用户参数）
  modelDescriptor?: ImageTransportDescriptor;
  // info Provider 特定参数包
  providerParams: Record<string, unknown>;
  // info 中止信号（异步 transport 在 poll 中忽略，单次 transport 在 submit 中使用）
  signal?: AbortSignal;
}

// info 创建 ImageGenerationModel 的选项
export interface CreateImageGenerationModelOptions {
  // info Provider 名称（用于 providerOptions 键）
  provider: string;
  // info Transport 实例
  transport: ImageGenerationTransport;
}

// info 构造一个 ImageModelV3，其 doGenerate 执行 submit→可选 poll→返回 urls
// info 返回图片 URL，由 SDK 自动下载为 GeneratedFile
// info 进度通过 options.providerOptions[provider].onProgress 暴露
// info 取消通过 options.abortSignal 传播
export function createImageGenerationModel(
  modelId: string,
  { provider, transport }: CreateImageGenerationModelOptions,
): ImageModelV3 {
  return {
    specificationVersion: 'v3',
    provider,
    modelId,
    maxImagesPerCall: 1,
    async doGenerate(options: ImageModelV3CallOptions) {
      const { abortSignal } = options;

      // info 已中止立即抛 AbortError
      if (abortSignal?.aborted) {
        throw createAbortError('Image generation aborted');
      }

      // info 提取 provider 特定参数包与 onProgress 回调
      const providerParams =
        (options.providerOptions?.[provider] as
          | Record<string, unknown>
          | undefined) ?? {};
      const onProgress =
        typeof providerParams.onProgress === 'function'
          ? (providerParams.onProgress as (progress: number) => void)
          : undefined;

      // info 提交任务
      const submitResult = await transport.submit({
        modelId,
        prompt: options.prompt,
        n: options.n,
        size: options.size,
        seed: options.seed,
        files: options.files,
        mask: options.mask,
        providerParams,
        signal: abortSignal,
      });

      // info 分支：同步返回 URL / 异步返回 taskId / 都没有
      let urls: string[];
      if (submitResult.imageUrls) {
        urls = submitResult.imageUrls;
      } else if (submitResult.taskId) {
        if (!transport.poll) {
          throw new Error(
            `${provider} returned a task id but does not implement polling`,
          );
        }

        // info 注册取消回调（中止时调用 transport.cancel）
        let cancelRequested = false;
        const cancelRemoteTask = () => {
          if (cancelRequested) return;
          cancelRequested = true;
          void transport
            .cancel?.(submitResult.taskId as string)
            .catch(() => {});
        };

        if (abortSignal?.aborted) {
          cancelRemoteTask();
          throw createAbortError('Image generation aborted');
        }

        abortSignal?.addEventListener('abort', cancelRemoteTask, {
          once: true,
        });
        try {
          urls = await transport.poll(submitResult.taskId, {
            signal: abortSignal,
            onProgress,
          });
        } finally {
          abortSignal?.removeEventListener('abort', cancelRemoteTask);
        }
      } else {
        urls = [];
      }

      return {
        images: urls,
        warnings: [],
        response: {
          timestamp: new Date(),
          modelId,
          headers: {},
        },
      };
    },
  };
}
