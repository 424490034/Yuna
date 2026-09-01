// info edgePrepareStep.ts：Edge 配置层页面观察逻辑（从退役的 agentLoop.ts 抽取）
// info 定位：buildUserMessage/prepareStepHook 共用的观察与工具判定纯函数
// info 依据：refactor-edge-agent-shared-base（Edge chat() 迁移共享循环后，观察注入以此配置层实现）

import type { ModelMessage, PrepareStepFunction, ToolSet } from 'ai';
import { aiLogger } from '../../../../logger';
import { formatSummary } from './tools/types';
import { getElementContext, formatElementContext } from './elementContext';
import {
  getEdgeViewElementResolver,
  getEdgePlaywrightService,
} from './edgePlaywrightWire';
import type { EdgePlaywrightServiceLike } from './tools/types';

// info 页面观察获取超时（15s）：视图未就绪/ariaSnapshot 挂起时防止 agent 卡死在调用模型前
const OBSERVATION_TIMEOUT_MS = 15_000;

// info 单次任务最大步数上限（从退役的 agentLoop.ts 迁移）
export const EDGE_PLAYWRIGHT_MAX_STEPS = 50;

// info 写操作工具集合：这些工具执行后的下一步需要刷新页面观察（懒刷新触发条件）
export const EDGE_WRITE_ACTION_TOOLS = new Set([
  'page_click_element',
  'page_type_in_page',
  'page_navigate_page',
  'page_open_page',
  'page_drag_element',
  'page_handle_dialog',
]);

// info 判断是否写操作工具（懒刷新触发条件）
export function isWriteActionTool(toolName: string): boolean {
  return EDGE_WRITE_ACTION_TOOLS.has(toolName);
}

// info 带超时获取页面观察（full=false 轻观察：标题/URL/事件，跳过 ariaSnapshot）
// info 完整快照由模型按需调用 page_read_page 获取
export async function getEdgeObservation(
  service: EdgePlaywrightServiceLike,
  conversationId: string,
  viewId: string,
  full = false,
): Promise<string> {
  try {
    const summary = await Promise.race([
      service.getSummary(conversationId, viewId, full),
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error(`页面观察超时（>${OBSERVATION_TIMEOUT_MS}ms）`)),
          OBSERVATION_TIMEOUT_MS,
        ),
      ),
    ]);
    return formatSummary(summary);
  } catch (err) {
    aiLogger.warn(
      `[edge-agent] 获取页面观察失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return '(无法获取当前页面观察，可先尝试 page_open_page 打开页面)';
  }
}

// info 获取用户选中元素富上下文文本（无选中或提取失败时返回 undefined，降级为仅使用页面观察）
export async function getEdgeElementContextText(
  conversationId: string,
  viewId: string,
  elementContext?: { selector?: string },
): Promise<string | undefined> {
  const selectedSelector = elementContext?.selector;
  if (typeof selectedSelector !== 'string' || selectedSelector.length === 0) {
    return undefined;
  }
  try {
    const ctx = await getElementContext(getEdgeViewElementResolver(), viewId, {
      selector: selectedSelector,
    });
    return (
      `【用户选中元素】\n${formatElementContext(ctx)}\n` +
      '（上述为前端选中的页面元素；如需操作请优先使用其中的引用 ref：page_click_element / page_type_in_page 等工具）'
    );
  } catch (err) {
    aiLogger.warn(
      `[edge-agent] 用户选中元素上下文提取失败（降级为仅使用页面观察）: ${err instanceof Error ? err.message : String(err)}`,
    );
    return undefined;
  }
}

// info 构建 Edge 用户消息：观察块 + 元素上下文块 + 原始用户消息
// info 对齐退役 agentLoop 的首轮注入语义（观察以同一 user 消息携带，不再单独成消息）
export function buildEdgeUserMessage(
  params: {
    message?: string;
  },
  observation: string,
  elementText?: string,
): string {
  const parts: string[] = [];
  if (observation) {
    parts.push(`【当前页面观察】\n${observation}`);
  }
  if (elementText) {
    parts.push(elementText);
  }
  parts.push(params.message ?? '');
  return parts.filter((p) => p.length > 0).join('\n\n');
}

// info 把观察块追加到最后一条 user 消息（prepareStep 的 messages 变异写法）
// info AI SDK prepareStep 返回 messages 时整组替换当前步消息，这里只改最后一条 user
function appendObservationToLastUserMessage(
  messages: ModelMessage[],
  observationBlock: string,
): ModelMessage[] {
  const next = [...messages];
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const msg = next[i];
    if (msg && msg.role === 'user') {
      const content = typeof msg.content === 'string'
        ? msg.content
        : JSON.stringify(msg.content);
      next[i] = {
        role: 'user',
        content: `${content}\n\n${observationBlock}`,
      };
      return next;
    }
  }
  // info 无 user 消息时追加一条（兜底，正常不触达）
  return [...next, { role: 'user', content: observationBlock }];
}

// info 创建 Edge prepareStep 钩子（每步调用）
// info 首轮（steps 为空）：异步获取页面观察 + 元素上下文，拼入最后一条 user 消息
// info 写操作工具执行后的下一步：刷新完整观察（懒刷新），让模型看到操作后的最新页面
// info 只读步：复用既有快照，不重复观察（对齐 VS Code 只读步复用语义）
// info @param chatParams Edge 对话参数（conversationId/tabId/elementContext 由共享层透传）
// info @returns PrepareStepFunction（异步获取观察后返回 messages 变异）
export async function createEdgePrepareStepHook(
  chatParams: Record<string, unknown>,
): Promise<PrepareStepFunction<ToolSet>> {
  const conversationId =
    typeof chatParams.conversationId === 'string'
      ? chatParams.conversationId
      : 'default';
  const viewId =
    typeof chatParams.tabId === 'string' ? chatParams.tabId : conversationId;
  const elementContext = chatParams.elementContext as
    | { selector?: string }
    | undefined;
  const service = getEdgePlaywrightService();
  // info 上一工具执行后的待刷新状态（闭包内跨步共享）
  let pendingRefresh = false;

  return async (options) => {
    const isFirstStep = options.steps.length === 0;
    // info 上一步是否为写操作工具（取最近一次 tool-call 的工具名）
    const lastToolCall = [...options.steps]
      .reverse()
      .find((s) => s.toolCalls.length > 0)?.toolCalls.at(-1)?.toolName;

    // info 写操作后：本步开始前刷新完整观察
    if (pendingRefresh) {
      pendingRefresh = false;
      const observation = await getEdgeObservation(
        service,
        conversationId,
        viewId,
        true,
      );
      if (observation) {
        return {
          messages: appendObservationToLastUserMessage(
            options.messages,
            `【页面观察刷新】\n${observation}`,
          ),
        };
      }
      return undefined;
    }

    // info 首轮：轻观察（full=false）+ 元素上下文，拼入当前用户消息
    if (isFirstStep) {
      const [observation, elementText] = await Promise.all([
        getEdgeObservation(service, conversationId, viewId, false),
        getEdgeElementContextText(
          conversationId,
          viewId,
          elementContext,
        ),
      ]);
      const userMessage = buildEdgeUserMessage(
        chatParams as { message?: string },
        observation,
        elementText,
      );
      // info 用拼接后的完整用户消息替换最后一条 user 消息（与共享层 userMessage 写入保持同文本）
      return {
        messages: replaceLastUserMessage(options.messages, userMessage),
      };
    }

    // info 标记写操作（本步工具执行后触发下一步刷新）—— 在本步返回前登记
    if (typeof lastToolCall === 'string' && isWriteActionTool(lastToolCall)) {
      pendingRefresh = true;
    }
    return undefined;
  };
}

// info 用新文本替换 messages 中最后一条 user 消息（首轮观察注入用）
function replaceLastUserMessage(
  messages: ModelMessage[],
  text: string,
): ModelMessage[] {
  const next = [...messages];
  for (let i = next.length - 1; i >= 0; i -= 1) {
    const msg = next[i];
    if (msg && msg.role === 'user') {
      next[i] = { role: 'user', content: text };
      return next;
    }
  }
  return [...next, { role: 'user', content: text }];
}
