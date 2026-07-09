// info Terminal FeatureAgent — 终端 AI 助手
// info 使用通用 createFeatureAgent 工厂，注入 Terminal 特化的 prompt / tools / userMessage builder

import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import type { UserMessageContent } from '../core/types';
import type { TerminalChatParams } from './terminal/types';
import { AiRuntimeCore } from '../core/AiRuntimeCore';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import { buildTerminalSystemPrompt } from './terminal/terminalPrompt';
import { getTerminalAiTools } from './terminal/terminalTools';
import { getSubagentRegistry } from './subagents/SubagentRegistry';
import {
  filesToImageParts,
  buildAttachmentManifest,
  assembleMultimodalContent,
} from './shared/fileUtils';

// info 终端 AI 的 maxSteps 默认为 50（多步推理需求）
const TERMINAL_MAX_STEPS = 50;

// info 构建终端用户消息（支持多模态图片附件 + 非图片附件清单）
function buildTerminalUserMessage(
  params: TerminalChatParams,
): UserMessageContent {
  const parts: string[] = [params.message];

  if (params.terminalOutput) {
    const truncatedOutput =
      params.terminalOutput.length > 8000
        ? `...(省略 ${params.terminalOutput.length - 8000} 字符)\n${params.terminalOutput.slice(-8000)}`
        : params.terminalOutput;
    parts.push('');
    parts.push('【当前终端输出】');
    parts.push(truncatedOutput);
  }

  if (params.cwd) {
    parts.unshift(`工作目录：${params.cwd}`);
  }

  // info 非图片附件 + 无可用源的图片 → 文本清单（此前静默丢弃，现修复：模型可见非图片附件）
  const files = params.files ?? [];
  const manifest = buildAttachmentManifest(files);
  const textContent = parts.join('\n') + manifest;

  // info 图片附件 → ImagePart（path-only 图片经 fileProcessor 读取内联，此前静默丢弃，现修复：对齐 App）
  const imageParts = filesToImageParts(files);

  return assembleMultimodalContent(textContent, imageParts);
}

// info 终端 FeatureAgent 配置（F38 注入子智能体调用能力）
const terminalConfig: FeatureAgentConfig = {
  featureType: 'terminal',
  maxSteps: TERMINAL_MAX_STEPS,
  buildSystemPrompt: (params) =>
    buildTerminalSystemPrompt({
      cwd: params?.cwd as string | undefined,
      terminalTitle: params?.terminalTitle as string | undefined,
      mode: params?.mode as 'resident' | 'claude' | 'opencode' | undefined,
    }),
  getTools: (key, mode?) =>
    getTerminalAiTools(
      key,
      mode as 'resident' | 'claude' | 'opencode' | undefined,
    ),
  buildUserMessage: buildTerminalUserMessage,
  // info F38 子智能体调用上下文（terminal 主 Agent 可调用的子智能体）
  subagentAccess: {
    callerAgentType: 'terminal',
    resolveCallableSubagents: () =>
      getSubagentRegistry().resolveCallableSubagents('terminal'),
  },
};

// info 创建 TerminalAiAgent（使用通用工厂）
export function createTerminalAiAgent(core?: AiRuntimeCore): FeatureAgent {
  return createFeatureAgent(terminalConfig, core);
}

// info 全局单例
const terminalAiAgentSingleton = createSingleton(
  createTerminalAiAgent,
  (agent) => agent.clearAllSessions(),
);

export function getTerminalAiAgent(): FeatureAgent {
  return terminalAiAgentSingleton.get();
}

export function resetTerminalAiAgent(): void {
  terminalAiAgentSingleton.reset();
}
