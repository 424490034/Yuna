import { loadOpenClawSkills } from '../core/skillLoader';
import {
  type EdgeChatSseEvent,
  type EdgeChatParams,
  filterSkillsByFeature,
} from './edge/types';
import type { FeatureAgent, FeatureAgentConfig } from './shared/featureAgent';
import { createFeatureAgent } from './createFeatureAgent';
import { createSingleton } from './shared/singleton';
import type { PersistentMessagePart } from '../core/session/types';
import {
  runEdgePlaywrightLoop,
  EDGE_PLAYWRIGHT_MAX_STEPS,
} from './edge/edgePlaywright/agentLoop';
import { buildEdgePlaywrightSystemPrompt } from './edge/edgePlaywright/promptTemplates';
import {
  configureEdgePlaywrightInfra,
  getEdgeNetworkFilter,
  getEdgePlaywrightService,
  grantAgentAudience,
} from './edge/edgePlaywright/edgePlaywrightWire';
import { createEdgeBrowserTools } from './edge/edgePlaywright/tools';
import { createSpawnSubagentTool } from '../../../ai/tools/builtins/SpawnSubagentTool';
import { getSubagentRegistry } from './subagents/SubagentRegistry';

// info 创建 EdgeAI FeatureAgent（VS Code 架构 Playwright 自循环模式）
// info chat() 使用新 runEdgePlaywrightLoop 循环（10 工具直调），替代共享 createFeatureAgent.chat()
// info 其余功能（getSystemPrompt/getTools/session）复用 createFeatureAgent 基建
export function createEdgeAiAgent(): FeatureAgent {
  // info F38 spawn_subagent 工具：供主循环外的通用工具发现路径（子智能体继承/MCP 注入）使用
  const spawnTool = createSpawnSubagentTool({
    callerAgentType: 'edge',
    resourceId: 'default-user',
    conversationId: 'default',
    modelRef: null,
  });

  const edgeConfig: FeatureAgentConfig = {
    featureType: 'edge',
    maxSteps: EDGE_PLAYWRIGHT_MAX_STEPS,
    buildSystemPrompt: async (params?: Record<string, unknown>) => {
      const tabUrl = params?.tabUrl as string | undefined;
      return buildEdgePlaywrightSystemPrompt(tabUrl);
    },
    // info 工具发现路径返回新 10 工具（默认会话实例化）+ spawn_subagent
    // info 真实执行路径（agentLoop）内部会用当前会话重新实例化工具，此处供 lifecycle/子智能体名称发现
    getTools: () => [
      ...createEdgeBrowserTools({
        service: getEdgePlaywrightService(),
        getConversationId: () => 'default',
        getActiveViewId: () => 'default',
      }),
      spawnTool,
    ],
    getAvailableSkills: async () => {
      const skills = await loadOpenClawSkills();
      return filterSkillsByFeature(skills, 'edge');
    },
    // info Edge chat() 已被覆盖（:429），buildUserMessage 永不执行；保留 passthrough 仅满足 FeatureAgentConfig 必填字段
    buildUserMessage: (params) => params.message,
    // info F38 子智能体调用上下文（edge 主 Agent 可调用的子智能体）
    subagentAccess: {
      callerAgentType: 'edge',
      resolveCallableSubagents: () => getSubagentRegistry().resolveCallableSubagents(),
    },
  };

  // info 使用共享工厂构建基础 FeatureAgent（systemPrompt/tools/session），然后覆盖 chat()
  const baseAgent = createFeatureAgent(edgeConfig);

  return {
    ...baseAgent,
    // info chat() 使用自研自循环（page-agent 模式），并包装会话历史写入与自动命名
    chat: (params: EdgeChatParams): AsyncIterable<EdgeChatSseEvent> => {
      return wrapEdgeChatWithSession(params, baseAgent);
    },
  };
}

// info 全局单例
const edgeAiAgentSingleton = createSingleton(
  createEdgeAiAgent,
);

export function getEdgeAiAgent(): FeatureAgent {
  return edgeAiAgentSingleton.get();
}

export function resetEdgeAiAgent(): void {
  edgeAiAgentSingleton.reset();
}

// info Edge 工具结果持久化截断上限（32KB，与 McpToolAdapter.MAX_TOOL_RESULT_SUMMARY_LENGTH 对齐）
// info 需容纳 page_screenshot_page 的完整 base64（viewport JPEG 实测 20~60KB）
const EDGE_TOOL_RESULT_MAX_PERSIST_CHARS = 32 * 1024;

// info 包装 runEdgePlaywrightLoop，在流层面写入会话历史（user/assistant）并触发自动命名
// info 解决 Edge 自循环不经过 createFeatureAgent.appendMessage 导致会话历史不持久化的问题
// info 重构：历史来源统一为后端 DB（单一权威源），不再信任前端注入的 params.history
// info 多轮审批时每轮 agent.chat 调用都会写入 user 消息，已知设计权衡（后续可基于 streamExecutionId 去重）
async function* wrapEdgeChatWithSession(
  params: EdgeChatParams,
  agent: FeatureAgent,
): AsyncIterable<EdgeChatSseEvent> {
  const conversationId = params.conversationId ?? 'default';

  // info 当 parentAnchorId 存在时（regenerate/resend 场景），跳过创建用户消息
  // info 前端已通过 createSibling API 创建了用户消息分支，后端只需将 assistant 关联到该消息
  const hasParentAnchor = !!params.parentAnchorId;

  if (!hasParentAnchor) {
    // info 写入用户消息（纯文本，供历史拼接与命名素材使用）
    await agent.appendMessage(conversationId, { role: 'user', content: params.message });
  }

  // info 流开始前创建空 assistant 记录（status=pending），确保无论流如何结束 DB 中都有占位
  // info 当 parentAnchorId 存在时，将 assistant 消息的 parentId 设为 parentAnchorId
  let assistantMessageId: string | undefined;
  try {
    assistantMessageId = await agent.appendMessage(
      conversationId,
      { role: 'assistant', content: '' },
      'pending',
      hasParentAnchor ? { parentId: params.parentAnchorId } : undefined,
    );
  } catch {
    // info 创建失败不影响流式输出
  }

  // info 从后端 DB 回读历史消息（单一权威源），排除刚写入的当前用户消息
  // info runEdgePlaywrightLoop 内部会单独拼接 currentUserMsg，此处只提供历史前缀
  const allDbMessages = (await agent.getSession(conversationId)) ?? [];
  const dbHistory = allDbMessages.slice(0, -1).map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
  }));

  // info 用 DB 历史覆盖前端注入的 params.history，确保 Edge 自循环使用权威历史
  const enrichedParams: EdgeChatParams = { ...params, history: dbHistory };

  // info 装配 Playwright 内核接线，并向该会话自身活跃视图授予 agent audience
  // info 会话隔离：仅授权本会话所属标签页，不越权访问其他标签页（多会话并发时互不可见）
  configureEdgePlaywrightInfra();
  grantAgentAudience(conversationId, params.tabId ? [params.tabId] : undefined);

  // info 收集助手回复文本
  let assistantText = '';
  let streamError: Error | undefined;
  // info 结构化 parts 累积（工具调用/结果/错误），流结束后与文本一并落库
  const structuredParts: PersistentMessagePart[] = [];
  try {
    for await (const event of runEdgePlaywrightLoop(enrichedParams, {
      service: getEdgePlaywrightService(),
      // info 共享网络过滤器：工具层前置拦截与共享清单展示与服务内判定同源
      networkFilter: getEdgeNetworkFilter(),
    })) {
      if (event.type === 'text-delta' && event.content) {
        assistantText += event.content;
      } else if (event.type === 'tool-call') {
        // info 工具调用 part（toolCallId 与后续 tool-result 按名配对）
        structuredParts.push({
          type: 'tool-call',
          toolCallId: event.toolCallId ?? `${event.toolName}-${structuredParts.length}`,
          toolName: event.toolName,
          args: event.args,
        });
      } else if (event.type === 'tool-result') {
        // info 工具结果 part：向前配对最近的同名 tool-call；结果截断至 32KB 防 DB 膨胀
        // info 与 McpToolAdapter 的 MAX_TOOL_RESULT_SUMMARY_LENGTH 对齐（截图等 base64 产物 ~几十 KB）
        const lastCall = [...structuredParts]
          .reverse()
          .find(
            (p): p is Extract<PersistentMessagePart, { type: 'tool-call' }> =>
              p.type === 'tool-call' && p.toolName === event.toolName,
          );
        const raw = typeof event.result === 'string'
          ? event.result
          : JSON.stringify(event.result);
        structuredParts.push({
          type: 'tool-result',
          toolCallId: event.toolCallId ?? lastCall?.toolCallId ?? `${event.toolName}-${structuredParts.length}`,
          toolName: event.toolName,
          result: raw.length > EDGE_TOOL_RESULT_MAX_PERSIST_CHARS
            ? `${raw.slice(0, EDGE_TOOL_RESULT_MAX_PERSIST_CHARS)}\n...(结果已截断)`
            : raw,
        });
      } else if (event.type === 'tool-error') {
        // info 工具错误 part
        structuredParts.push({
          type: 'error',
          message: typeof event.error === 'string'
            ? event.error
            : JSON.stringify(event.error),
        });
      } else if (event.type === 'error') {
        // info 流级错误 part（异常中断也保留证据）
        structuredParts.push({
          type: 'error',
          message: event.message,
          code: event.code,
          retryable: event.retryable,
          statusCode: event.statusCode,
        });
      }
      yield event;
      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }
  } catch (err) {
    streamError = err instanceof Error ? err : new Error(String(err));
    yield {
      type: 'error',
      message: `Edge 会话包装异常: ${streamError.message}`,
      code: 'EDGE_SESSION_WRAP_ERROR',
    } as EdgeChatSseEvent;
  } finally {
    // info finally 确保无论 generator 以何种方式终止都能回填 assistant 内容到 DB
    // fix 之前 updateMessageContent 位于 yield 后的 try 块中，当消费者 break 出
    // for-await-of 循环时 generator 被 return() 终止，导致代码不会执行
    if (assistantMessageId) {
      const finalStatus = streamError
        ? 'error'
        : params.signal?.aborted
          ? 'aborted'
          : 'complete';
      void agent.updateMessageContent(
        assistantMessageId,
        assistantText || '',
        finalStatus,
      );
      // info 工具证据回填：Edge 自循环不经过 PersistenceListener，parts 需在此显式持久化
      if (structuredParts.length > 0 && agent.updateMessageParts) {
        void agent
          .updateMessageParts(assistantMessageId, structuredParts)
          .catch(() => undefined);
      }
    }
    // info 有内容且无异常时异步触发命名
    if (assistantText && !streamError) {
      void agent.triggerAutoNaming(conversationId, params.modelId);
    }
  }
}
