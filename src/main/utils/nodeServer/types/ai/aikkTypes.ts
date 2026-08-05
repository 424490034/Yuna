/** aiKK 人格系统类型定义 */

/** 部署状态枚举 */
export enum DeployStatus {
  /** 未部署 */
  NOT_DEPLOYED = 'not_deployed',
  /** 已部署 */
  DEPLOYED = 'deployed',
  /** 部署中 */
  DEPLOYING = 'deploying',
  /** 部署失败 */
  FAILED = 'failed',
}

/** 部署结果接口 */
export interface DeployResult {
  /** 是否成功 */
  success: boolean;
  /** 状态信息 */
  status: DeployStatus;
  /** 已写入的文件列表 */
  writtenFiles: string[];
  /** 错误信息 */
  error?: string;
}

/** 性格预设类型 */
export type PersonalityPreset = 'sweet' | 'professional' | 'funny' | 'cool' | 'custom';

/** 性格配置 */
export interface PersonalityConfig {
  /** 性格预设 */
  preset: PersonalityPreset;
  /** 自定义性格描述（仅 preset 为 custom 时有效） */
  customDescription?: string;
}

/** aiKK 配置向导步骤 */
export type AIKKSetupWizardStep = 'profile' | 'deploy' | 'gateway' | 'model' | 'voice' | 'display' | 'done';

/** aiKK 配置 */
export interface AIKKConfig {
  /** AI 名称 */
  petName: string;
  /** 用户称呼 */
  userName: string;
  /** 性格配置 */
  personality: PersonalityConfig;
  /** 工作目录路径（可选，默认解析到绑定的 OpenClaw Agent workspace） */
  workspaceDir?: string;
  /** 绑定的 Agent ID（精灵球通信使用的 Agent） */
  agentId?: string;
  /** 首次配置是否完成 */
  setupComplete?: boolean;
  /** 配置向导当前步骤 */
  wizardStep?: AIKKSetupWizardStep;
}

/** 性格模板 */
export interface PersonalityTemplate {
  /** 预设 ID */
  id: PersonalityPreset;
  /** 预设名称 */
  name: string;
  /** 显示名称（带 emoji） */
  displayName: string;
  /** 描述 */
  description: string;
  /** 性格特点列表 */
  traits: string[];
  /** 说话风格 */
  speakingStyle: string;
  /** 示例语句 */
  examples: string[];
}

/** 性格选项（用于前端选择器） */
export interface PersonalityOption {
  /** 预设值 */
  value: PersonalityPreset;
  /** 显示标签 */
  label: string;
  /** 描述 */
  description: string;
}

/** 生成的文件内容 */
export interface GeneratedFiles {
  /** AGENTS.md 内容 */
  agentsMd: string;
  /** SOUL.md 内容 */
  soulMd: string;
  /** USER.md 内容 */
  userMd: string;
  /** HEARTBEAT.md 内容 */
  heartbeatMd: string;
  /** IDENTITY.md 内容 */
  identityMd: string;
}

/** 文件写入结果 */
export interface WriteResult {
  /** 是否成功 */
  success: boolean;
  /** 生成的文件内容 */
  files: GeneratedFiles;
  /** 已写入的文件路径列表 */
  written: string[];
  /** 错误信息 */
  error?: string;
}

/** 文件生成请求 */
export interface FilesGenerateRequest {
  /** AI 名称 */
  petName: string;
  /** 用户称呼 */
  userName: string;
  /** 性格配置 */
  personality: PersonalityConfig;
  /** 目标目录（可选） */
  targetDir?: string;
  /** 是否覆写已存在的文件 */
  overwrite?: boolean;
  /** 是否备份已存在的文件 */
  backup?: boolean;
}

/** 默认 aiKK 配置 */
export const DEFAULT_AIKK_CONFIG: AIKKConfig = {
  petName: '小助手',
  userName: '主人',
  personality: {
    preset: 'professional',
  },
  agentId: '',
  setupComplete: false,
  wizardStep: 'profile',
};

/** 模型信息 */
export interface ModelInfo {
  /** 模型ID */
  id: string;
  /** 模型短名 */
  shortName: string;
  /** 模型图标（2字母缩写） */
  icon: string;
  /** 模型颜色 */
  color: string;
  /** 服务商 */
  provider: string;
}

/** 模型切换结果 */
export interface ModelSwitchResult {
  /** 是否成功 */
  success: boolean;
  /** 模型信息 */
  model: ModelInfo | null;
  /** 错误信息 */
  error: string | null;
}

/** 截图结果 */
export interface ScreenshotResult {
  /** 是否成功 */
  success: boolean;
  /** 文件路径 */
  filepath: string | null;
  /** 错误信息 */
  error: string | null;
}
