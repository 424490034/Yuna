// info App FeatureAgent — 通用 AI 助手
// info 使用通用 createFeatureAgent 工厂，注入 App 特化的 prompt / tools
// info 跨域任务通过子智能体委派（subagentAccess）实现

import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import { DEFAULT_SESSION_CONFIG } from './shared/featureAgent';
import type { TerminalChatParams } from './terminal/types';
import type { UserMessageContent } from '../core/types';
import { buildAppSystemPrompt } from './app/appPrompt';
import { getAppAiTools } from './app/appTools';
import { getSubagentRegistry } from './subagents/SubagentRegistry';
import { filesToImageParts, assembleMultimodalContent } from './shared/fileUtils';

// info 格式化文件大小为可读字符串（仅用于无本地路径附件的清单展示）
function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 || value >= 10 ? 0 : 1)} ${units[i]}`;
}

// info 构建通用助手用户消息（附件按模型能力分流）
// info 同时产出「路径文本清单」+「图片 ImagePart」，由 NativeModel 按 supportsVision 决定去留：
// info   视觉模型 → 图片内联为 image_url（cherry-studio 逻辑）
// info   纯文本模型 → 图片被丢弃，仅保留路径文本（模型据此调用视觉/处理工具按路径读取）
function buildAppUserMessage(params: TerminalChatParams): UserMessageContent {
  const files = params.files ?? [];
  if (files.length === 0) return params.message;

  // info 图片附件 → ImagePart（image 优先取 base64 data，无则取本地路径由 fileProcessor 读取内联）
  const imageParts = filesToImageParts(files);

  // info 附件清单（含本地路径）—— 纯文本模型据此调用工具按路径读取
  // info App 使用全量清单（含已内联图片的路径 + 视觉工具提示），区别于 shared buildAttachmentManifest 的遗留清单
  const lines: string[] = [params.message, '', '【附件】'];
  for (const f of files) {
    const isImage = f.type.startsWith('image/');
    if (f.path) {
      // info P0: 清洗尾部反斜杠，避免模型将文件路径误识别为目录
      const cleanPath = f.path.replace(/\\+$/, '');
      const hint = isImage ? '（纯文本模型可调用视觉理解工具，传入该路径分析图片）' : '';
      lines.push(`- ${f.name}（${f.type || '未知类型'}）：${cleanPath}${hint}`);
    } else {
      // info 无本地路径（如剪贴板粘贴图片）：仅提示文件名/类型/大小
      lines.push(`- ${f.name}（${f.type || '未知类型'}，${formatBytes(f.size)}，无本地路径）`);
    }
  }
  const textContent = lines.join('\n');

  return assembleMultimodalContent(textContent, imageParts);
}

// info App FeatureAgent 配置
const appConfig: FeatureAgentConfig = {
  featureType: 'app',
  maxSteps: 80,
  buildSystemPrompt: () => buildAppSystemPrompt(),
  getTools: () => getAppAiTools(),
  buildUserMessage: buildAppUserMessage,
  sessionConfig: DEFAULT_SESSION_CONFIG,
  subagentAccess: {
    callerAgentType: 'app',
    resolveCallableSubagents: () => getSubagentRegistry().resolveCallableSubagents('app'),
  },
};

// info 创建 AppAiAgent
export function createAppAiAgent(): FeatureAgent {
  return createFeatureAgent(appConfig);
}

// info 全局单例
const appAiAgentSingleton = createSingleton(
  createAppAiAgent,
  (agent) => agent.clearAllSessions(),
);

export function getAppAiAgent(): FeatureAgent {
  return appAiAgentSingleton.get();
}

export function resetAppAiAgent(): void {
  appAiAgentSingleton.reset();
}