// info 会话自动命名服务 — 对话结束后用 AI 生成简短标题（参考 Cherry Studio TopicNamingService）
// info 两步走标题策略的第 2 步：即时占位（SessionManager.appendMessage 已处理）+ AI 摘要覆盖（本服务）
// info 守卫：手动重命名过的会话跳过；每会话仅自动命名一次（进程生命周期内）

import type { ModelMessage } from 'ai';
import type { SessionManager } from './sessionManager';
import { getAiRuntimeCore } from './AiRuntimeCore';
import type { AIAssistantRuntimeConfig } from './types';
import { resolveRuntimeConfigForAccount } from './resolveAIAssistantRuntimeConfig';
import { aiLogger } from '../../logger';
import { broadcastToAllWindows } from '../../nodeServer/utils/ipcBroadcast';

// info 自动命名 IPC 广播通道（main → renderer，通知渲染端刷新会话标题）
export const SESSION_AUTO_RENAMED_CHANNEL = 'ai:session-auto-renamed';

// info 命名用对话消息上限（取最近若干条，控制 token 成本）
const NAMING_MESSAGE_LIMIT = 5;

// info 已自动命名过的会话集合（进程生命周期内每会话仅命名一次，防止重复调用 AI）
const namedSessions = new Set<string>();

// info 广播事件 payload 类型
export interface SessionAutoRenamedPayload {
  // info Feature 类型（edge/terminal/...）
  featureType: string;
  // info 会话 ID
  conversationId: string;
  // info 新标题
  title: string;
}

/**
 * info 尝试用 AI 摘要为会话生成简短标题
 * info 守卫：会话不存在 / 已手动重命名 / 已自动命名过 → 跳过
 * info 成功后更新标题并广播 IPC 通知渲染端刷新
 */
export async function maybeRenameFromSummary(params: {
  // info 会话 ID
  conversationId: string;
  // info 会话管理器（读消息/meta、更新标题）
  sessionManager: SessionManager;
  // info Feature 类型（广播 payload 用）
  featureType: string;
  // info 命名用模型 ID（可选，未指定则用运行时默认模型）
  modelId?: string;
}): Promise<void> {
  const { conversationId, sessionManager, featureType, modelId } = params;

  // info 守卫 1：会话不存在则跳过
  const meta = await sessionManager.getSessionMeta(conversationId);
  if (!meta) {
    return;
  }

  // info 守卫 2：手动重命名过的会话不自动命名
  if (meta.isNameManuallyEdited) {
    return;
  }

  // info 守卫 3：已自动命名过的会话不重复命名
  if (namedSessions.has(conversationId)) {
    return;
  }

  // info 取最近若干条消息作为命名素材
  const messages = await sessionManager.getMessages(conversationId);
  if (messages.length === 0) {
    return;
  }

  const recentMessages = messages.slice(-NAMING_MESSAGE_LIMIT);

  try {
    const core = getAiRuntimeCore();

    // info 解析命名用模型配置（指定 modelId 则用对应账户配置，否则用运行时默认）
    const rawConfig = modelId
      ? await resolveRuntimeConfigForAccount(modelId)
      : await core.resolveRuntimeConfig();
    const runtimeConfigOverride: AIAssistantRuntimeConfig | undefined = rawConfig ?? undefined;

    // info 构建对话文本（[用户]/[助手] 标签 + 内容）
    const dialogText = recentMessages
      .map((m: ModelMessage) => {
        const content =
          typeof m.content === 'string' ? m.content : JSON.stringify(m.content);
        const roleLabel = m.role === 'user' ? '用户' : '助手';
        return `[${roleLabel}] ${content}`;
      })
      .join('\n');

    // info 调 AI 生成标题（单步，无工具）
    const result = await core.generate({
      systemPrompt:
        '请将以下对话总结为一个简短的中文标题，不超过 10 个字，不要使用标点符号或特殊符号，不要加引号，只输出标题文字本身。',
      userMessage: dialogText,
      tools: {},
      maxSteps: 1,
      runtimeConfigOverride,
    });

    // info 清理生成结果（去空白、去引号、截断）
    const rawTitle = (result.text || '').trim();
    const cleanTitle = rawTitle
      .replace(/^["'""\s]+|["'""\s]+$/g, '')
      .slice(0, 20);

    if (!cleanTitle) {
      aiLogger.warn(
        `[SessionNaming] 命名结果为空，保留原标题: conversationId=${conversationId}`,
      );
      return;
    }

    // info 更新标题（自动命名，不改变 isNameManuallyEdited）
    await sessionManager.updateTitle(conversationId, cleanTitle);
    // info 标记已命名，防止重复
    namedSessions.add(conversationId);

    // info 广播通知渲染端刷新会话标题
    const payload: SessionAutoRenamedPayload = {
      featureType,
      conversationId,
      title: cleanTitle,
    };
    broadcastToAllWindows(null, SESSION_AUTO_RENAMED_CHANNEL, payload);

    aiLogger.info(
      `[SessionNaming] 会话已自动命名: conversationId=${conversationId}, title=${cleanTitle}`,
    );
  } catch (err) {
    aiLogger.warn(
      `[SessionNaming] 自动命名失败（保留原标题）: conversationId=${conversationId}, ` +
        `error=${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * info 重置命名记录（会话被清除后调用，允许后续同 id 会话重新命名）
 */
export function clearNamingRecord(conversationId: string): void {
  namedSessions.delete(conversationId);
}

// info 清除所有命名记录（clearAllSessions 时调用，允许后续同 ID 会话重新命名）
export function clearAllNamingRecords(): void {
  namedSessions.clear();
}
