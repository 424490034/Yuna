// info Wallpaper FeatureAgent — 壁纸 AI 助手
// info 使用通用 createFeatureAgent 工厂，仅注入 Wallpaper 特化的 prompt / tools
// info buildUserMessage 接入共享文件处理工具，确保文件/文件夹附件信息传给 LLM

import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import type { FeatureChatParams } from './shared/featureChatParams';
import type { UserMessageContent } from '../core/types';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import { DEFAULT_SESSION_CONFIG } from './shared/featureAgent';
import { buildWallpaperSystemPrompt } from './wallpaper/wallpaperPrompt';
import { getWallpaperAiTools } from './wallpaper/wallpaperTools';
import {
  filesToImageParts,
  buildAttachmentManifest,
  assembleMultimodalContent,
} from './shared/fileUtils';
import { getSubagentRegistry } from './subagents/SubagentRegistry';

// info 构建壁纸用户消息（支持文件附件：图片转 ImagePart + 所有文件路径写入文本清单）
function buildWallpaperUserMessage(params: FeatureChatParams): UserMessageContent {
  const files = params.files ?? [];

  // info 无附件时直接返回纯文本
  if (files.length === 0) return params.message;

  // info 图片附件 → ImagePart（视觉模型内联）
  const imageParts = filesToImageParts(files);

  // info 附件清单（含本地路径，includeImagePath 默认 true）— 非多模态模型据此感知文件/文件夹
  const manifest = buildAttachmentManifest(files);
  const textContent = params.message + manifest;

  return assembleMultimodalContent(textContent, imageParts);
}

// info Wallpaper FeatureAgent 配置
const wallpaperConfig: FeatureAgentConfig = {
  featureType: 'wallpaper',
  maxSteps: 5,
  buildSystemPrompt: () => buildWallpaperSystemPrompt(),
  getTools: () => getWallpaperAiTools(),
  buildUserMessage: buildWallpaperUserMessage,
  sessionConfig: DEFAULT_SESSION_CONFIG,
  // info F38 子智能体调用上下文（wallpaper 主 Agent 可调用的子智能体）
  subagentAccess: {
    callerAgentType: 'wallpaper',
    resolveCallableSubagents: () => getSubagentRegistry().resolveCallableSubagents(),
  },
};

// info 创建 WallpaperAiAgent
export function createWallpaperAiAgent(): FeatureAgent {
  return createFeatureAgent(wallpaperConfig);
}

// info 全局单例
const wallpaperAiAgentSingleton = createSingleton(
  createWallpaperAiAgent,
  (agent) => agent.clearAllSessions(),
);

export function getWallpaperAiAgent(): FeatureAgent {
  return wallpaperAiAgentSingleton.get();
}

export function resetWallpaperAiAgent(): void {
  wallpaperAiAgentSingleton.reset();
}
