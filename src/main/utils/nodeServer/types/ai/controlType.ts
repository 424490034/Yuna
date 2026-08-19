import { ControlInitData } from '..';
import { BinaryInstallSettings } from '../../../../../shared/types/binary';

export interface ToolPolicyConfig {
  profile?: string;
  allow?: string[];
  deny?: string[];
  ownerOnly?: string[];
}

export type AISkillEntryConfig = {
  enabled?: boolean;
  apiKey?: string;
  env?: Record<string, string>;
  config?: Record<string, unknown>;
};

export type AISkillsConfig = {
  allowBundled?: string[];
  entries?: Record<string, AISkillEntryConfig>;
  install?: {
    enabledKinds?: Array<'download' | 'node' | 'go' | 'uv' | 'brew'>;
    nodeManager?: 'npm' | 'pnpm' | 'yarn' | 'bun';
    preferBrew?: boolean;
  };
};

// info 模型提供方类型
export type ModelProvider = 'openai' | 'zhipu';

// info AI全局配置
export type AIControl = {
  // apiKey: 通用模型 API 密钥，用于调用 OpenAI 兼容的模型接口
  //         使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  apiKey: string;
  // modelId: 默认使用的模型 ID，如 'deepseek-v3.2'
  //          使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  modelId: string;
  // maxSteps: AI 助手最大执行步数，控制工具调用链的最大长度
  //           使用位置: aiHelper 运行时
  maxSteps: number;
  // aiUrl: 通用模型 API 地址，如 'https://api.deepseek.com'
  //        使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  aiUrl: string;
  // aiHelperUrl: AI助手专用 API 地址（可选），若配置则 aiHelper 优先使用此地址
  //              使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  aiHelperUrl?: string;
  // aiHelperApiKey: AI助手专用 API 密钥（可选），若配置则 aiHelper 优先使用此密钥
  //                 使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  aiHelperApiKey?: string;
  // modelProvider: 模型提供方类型，支持 'openai' 或 'zhipu'
  //                使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  //                选择 zhipu 时会自动设置 aiHelperUrl 和 modelId
  modelProvider?: ModelProvider;
  // zhipuEndpoint: 智普 GLM 端点类型，仅当 modelProvider 为 'zhipu' 时生效
  //                使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  zhipuEndpoint?: 'cn' | 'global' | 'coding-cn' | 'coding-global';
  // zhipuCodingPlan: 智普 GLM 是否为包月套餐（Coding Plan）
  //                  开启时自动使用 coding 端点，关闭时使用标准端点
  //                  使用位置: AIAgentAppConfig, aiHelper/runEmbedded
  zhipuCodingPlan?: boolean;
  // zhipuModelId: 智普 GLM 模型 ID，仅当 modelProvider 为 'zhipu' 时生效
  //               使用位置: AIAgentAppConfig, Console, aiHelper/runEmbedded
  zhipuModelId?: string;
  // authProfileId: 认证配置文件 ID，用于关联 AIAuthProfiles 中的认证信息
  //                使用位置: aiHelper/runEmbedded
  authProfileId?: string;
  // piProvider: pi-coding-agent 运行时的模型提供商，如 'openai'
  //             使用位置: aiHelper/runEmbedded
  piProvider?: string;
  // piModelId: pi-coding-agent 运行时使用的模型 ID（可选）
  //            使用位置: aiHelper/runEmbedded
  piModelId?: string;
  // piWorkspace: pi-coding-agent 运行时的工作空间路径
  //              使用位置: aiHelper/runEmbedded
  piWorkspace?: string;
  // imageModelId: 图片生成模型 ID，如 'gpt-4o-image-vip'
  //               使用位置: aiHelper 图像生成工具
  imageModelId?: string;
  // enableGenerateImage: 是否启用图像生成工具（全局开关）
  //                      使用位置: aiRuntime PaintingTool 门控 + Composer generateImage toggle
  enableGenerateImage?: boolean;
  // videoModelId: 视频生成模型 ID，如 'sora-2'
  //               使用位置: aiHelper 视频生成工具
  videoModelId?: string;
  // musicModelId: 音乐生成模型 ID，如 'suno-v3'
  //               使用位置: aiHelper 音乐生成工具
  musicModelId?: string;
  // skills: AI 技能配置，包括允许的捆绑技能和技能特定配置
  //         使用位置: aiHelper/skills
  skills?: AISkillsConfig;
  // toolPolicy: 工具策略配置，控制 AI 助手可用的工具集
  //              使用位置: aiHelper 工具策略管理
  toolPolicy?: ToolPolicyConfig;
  // aiAssistantModelRef: AI 助手模型引用，指向 OpenClaw Provider 配置层的模型
  //                     格式：`${providerKey}/${modelId}`，如 'openai/gpt-5.2'
  //                     为空时回退到旧的 apiKey/aiUrl/modelId 配置
  //                     使用位置: AiRuntimeCore 配置解析
  aiAssistantModelRef?: string;
  // feature.binary.install_settings: 编码 CLI/二进制工具安装下载源设置（镜像 + GitHub 加速 + 签名）
  //                                 使用位置: codeCli/packageManager.buildMiseEnv 安装环境注入
  'feature.binary.install_settings'?: BinaryInstallSettings;
} & ControlInitData;
