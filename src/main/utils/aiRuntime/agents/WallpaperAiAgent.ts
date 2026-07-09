// info Wallpaper FeatureAgent — 壁纸 AI 助手
// info 使用通用 createFeatureAgent 工厂，仅注入 Wallpaper 特化的 prompt / tools

import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import { DEFAULT_SESSION_CONFIG } from './shared/featureAgent';
import { buildWallpaperSystemPrompt } from './wallpaper/wallpaperPrompt';
import { getWallpaperAiTools } from './wallpaper/wallpaperTools';

// info Wallpaper FeatureAgent 配置
const wallpaperConfig: FeatureAgentConfig = {
  featureType: 'wallpaper',
  maxSteps: 5,
  buildSystemPrompt: () => buildWallpaperSystemPrompt(),
  getTools: () => getWallpaperAiTools(),
  buildUserMessage: (params) => params.message,
  sessionConfig: DEFAULT_SESSION_CONFIG,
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
