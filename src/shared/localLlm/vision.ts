/**
 * 视觉理解共享类型与推荐模型清单。
 */

// 模型下载来源
export type VisionSource = 'modelscope' | 'huggingface';

// 推荐的视觉模型仓库（均为已核实存在主权重与 mmproj 的公开仓库）
export interface VisionRecommendedRepo {
  // 唯一键
  key: string;
  // 仓库 ID（owner/name）
  repoId: string;
  // 展示名称
  label: string;
  // 体积与特点说明
  note: string;
  // 默认下载来源
  source: VisionSource;
}

// 内置推荐清单（Qwen2-VL-2B 约 1.6GB 为默认小型档）
export const VISION_RECOMMENDED_REPOS: readonly VisionRecommendedRepo[] = [
  {
    key: 'qwen2-vl-2b',
    repoId: 'ggml-org/Qwen2-VL-2B-Instruct-GGUF',
    label: 'Qwen2-VL-2B（均衡推荐）',
    note: '主模型 Q4_K_M + mmproj 共约 1.6GB，中文看图与视频问答均衡',
    source: 'modelscope',
  },
  {
    key: 'smolvlm2-500m',
    repoId: 'ggml-org/SmolVLM2-500M-Video-Instruct-GGUF',
    label: 'SmolVLM2-500M 视频特化（最轻量）',
    note: '共约 0.5GB，加载快，适合轻量体验视频理解',
    source: 'modelscope',
  },
  {
    key: 'qwen2.5-vl-3b',
    repoId: 'ggml-org/Qwen2.5-VL-3B-Instruct-GGUF',
    label: 'Qwen2.5-VL-3B（更清晰）',
    note: '共约 2.6GB，文字识别与细节描述更准确',
    source: 'modelscope',
  },
];

// 解析出的部署文件对
export interface VisionRepoFilesInfo {
  repoId: string;
  source: VisionSource;
  mainFile: { name: string; sizeBytes: number | null; sha256: string | null; downloaded: boolean } | null;
  mmprojFile: { name: string; sizeBytes: number | null; sha256: string | null; downloaded: boolean } | null;
  message?: string;
}

// 抽帧结果项
export interface VisionFrameItem {
  index: number;
  timeSec: number;
  timeLabel: string;
  dataUrl: string;
}

// 视频抽帧响应
export interface VisionVideoFrames {
  videoPath: string;
  videoName: string;
  durationSec: number;
  frames: VisionFrameItem[];
  // 失败原因（成功时为空）
  error?: string;
}

// 选择媒体响应
export interface VisionPickedMedia {
  canceled: boolean;
  images?: string[];
  videoPath?: string;
  // 部分图片被跳过时的说明
  message?: string;
}

// 视觉对话消息里的媒体项
export interface VisionInputImage {
  dataUrl: string;
  label?: string;
}

// 视觉对话响应
// 工具调用轨迹项
export interface VisionToolTraceItem {
  name: string;
  argsPreview: string;
  ok: boolean;
  summary: string;
}

// 外部接入卡片里的 MCP 服务器条目
export interface VisionExtMcpItem {
  id: string;
  name: string;
  transport: string;
  isActive: boolean;
  // 是否由视觉卡片自行添加（允许在卡片中移除，避免误删宿主原有配置）
  addedByVision: boolean;
}

// 外部接入卡片里的自定义 Skill 条目
export interface VisionExtSkillItem {
  id: string;
  name: string;
  content: string;
  origin: 'custom' | 'folder';
}

// 外部接入配置视图
export interface VisionExtConfigView {
  mcpServers: VisionExtMcpItem[];
  skills: VisionExtSkillItem[];
  enabledServerIds: string[];
  enabledSkillIds: string[];
}

export interface VisionChatResult {
  ok: boolean;
  text?: string;
  error?: string;
  durationMs?: number;
  // 本轮调用的外部工具轨迹
  toolTrace?: VisionToolTraceItem[];
}
