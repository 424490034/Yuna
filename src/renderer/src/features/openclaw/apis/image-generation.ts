/**
 * 图片生成配置 API Hooks
 * 连接 OpenClaw image-generation 后端配置接口
 */
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/** 图片生成模型配置 */
export interface ImageGenerationModelConfig {
  /** 主图片生成模型 */
  primary: string | null;
  /** 备用图片生成模型 */
  fallbacks: string[];
  /** 超时时间 */
  timeoutMs: number | null;
}

/** OpenAI 兼容图片 Relay 配置 */
export interface OpenAiImageRelayConfig {
  /** 是否启用 */
  enabled: boolean;
  /** 接口地址 */
  baseUrl: string;
  /** 模型 ID */
  model: string;
  /** Provider Key */
  providerKey?: string;
  /** API Key 是否已配置 */
  apiKeyConfigured: boolean;
}

/** 图片生成配置快照 */
export interface ImageGenerationSettingsSnapshot {
  /** 模型配置 */
  config: ImageGenerationModelConfig;
  /** 是否启用自动 provider fallback */
  autoProviderFallback: boolean;
  /** 默认 Agent ID */
  defaultAgentId: string;
  /** OpenAI 兼容 Relay 配置 */
  openAiRelay: OpenAiImageRelayConfig;
}

/** 图片生成配置响应 */
export interface ImageGenerationConfigResponse {
  /** 是否成功 */
  success: boolean;
  /** 配置快照 */
  data: ImageGenerationSettingsSnapshot;
  /** 错误信息 */
  error?: string;
}

/** 保存图片生成配置参数 */
export interface SaveImageGenerationConfigParams {
  /** 是否启用 */
  enabled: boolean;
  /** OpenAI 兼容接口地址 */
  baseUrl: string;
  /** 图片模型 ID */
  model?: string;
  /** 图片 API Key */
  apiKey?: string;
}

/** 保存图片生成配置响应 */
export interface SaveImageGenerationConfigResponse {
  /** 是否成功 */
  success: boolean;
  /** 配置快照 */
  data: ImageGenerationSettingsSnapshot;
  /** API Key 是否已配置 */
  apiKeyConfigured: boolean;
  /** 是否需要重启 */
  restartRequired: boolean;
  /** 错误信息 */
  error?: string;
}

/** 图片生成状态响应 */
export interface ImageGenerationStatusResponse {
  /** 是否成功 */
  success: boolean;
  /** 当前是否可用 */
  available: boolean;
  /** 不可用原因 */
  reason?: string;
  /** 插件版本 */
  pluginVersion?: string;
}

/** 图片生成 Provider 行 */
export interface ImageGenerationProviderRow {
  /** Provider ID */
  id: string;
  /** Provider 名称 */
  label: string;
  /** 默认模型 */
  defaultModel: string;
  /** 是否已配置认证 */
  configured: boolean;
  /** 当前是否可用 */
  available: boolean;
  /** 是否已选中 */
  selected: boolean;
  /** 模型列表 */
  models: string[];
}

/** 图片生成 Provider 响应 */
export interface ImageGenerationProvidersResponse {
  /** 是否成功 */
  success: boolean;
  /** Provider 列表 */
  data: ImageGenerationProviderRow[];
  /** 错误信息 */
  error?: string;
}

/** 图片生成测试参数 */
export interface ImageGenerationTestParams {
  /** Agent ID */
  agentId?: string;
  /** 测试提示词 */
  prompt?: string;
  /** 模型引用 */
  model?: string;
}

/** 图片生成测试输出 */
export interface ImageGenerationTestOutput {
  /** 输出文件路径 */
  path: string;
  /** 输出 MIME 类型 */
  mimeType: string;
  /** 文件大小 */
  size: number;
}

/** 图片生成测试结果 */
export interface ImageGenerationTestData {
  /** 是否成功 */
  success: boolean;
  /** Agent ID */
  agentId: string;
  /** 执行命令 */
  command: string;
  /** 耗时 */
  durationMs: number;
  /** 错误信息 */
  error?: string;
  /** 运行结果 */
  result?: {
    /** 输出文件 */
    outputs: ImageGenerationTestOutput[];
    /** Provider */
    provider: string;
    /** 模型 */
    model: string;
  };
}

/** 图片生成测试响应 */
export interface ImageGenerationTestResponse {
  /** 是否成功 */
  success: boolean;
  /** 测试结果 */
  data?: ImageGenerationTestData;
  /** 错误信息 */
  error?: string;
  /** 错误详情 */
  detail?: string;
}

/** 获取图片生成配置 */
export const useImageGenerationConfig = () =>
  useRequest<ImageGenerationConfigResponse, Record<string, never>>(
    {
      url: NodeIPCServerUrl.OpenClawImageGenerationConfig,
      method: 'post',
    },
    { manual: true },
  );

/** 保存图片生成配置 */
export const useImageGenerationSave = () =>
  useRequest<SaveImageGenerationConfigResponse, SaveImageGenerationConfigParams>(
    {
      url: NodeIPCServerUrl.OpenClawImageGenerationSave,
      method: 'post',
    },
    { manual: true },
  );

/** 检查图片生成状态 */
export const useImageGenerationStatus = () =>
  useRequest<ImageGenerationStatusResponse, Record<string, never>>(
    {
      url: NodeIPCServerUrl.OpenClawImageGenerationStatus,
      method: 'post',
    },
    { manual: true },
  );

/** 获取图片生成 Provider */
export const useImageGenerationProviders = () =>
  useRequest<ImageGenerationProvidersResponse, Record<string, never>>(
    {
      url: NodeIPCServerUrl.OpenClawImageGenerationProviders,
      method: 'post',
    },
    { manual: true },
  );

/** 测试图片生成 */
export const useImageGenerationTest = () =>
  useRequest<ImageGenerationTestResponse, ImageGenerationTestParams>(
    {
      url: NodeIPCServerUrl.OpenClawImageGenerationTest,
      method: 'post',
    },
    { manual: true },
  );
