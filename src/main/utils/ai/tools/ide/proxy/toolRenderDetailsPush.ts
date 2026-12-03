/**
 * 工具渲染细节的实时 UI 推送。
 *
 * 主进程把细节作为独立事件发送给当前 IDE 窗口，渲染层按 toolCallId 关联到工具块；
 * 事件不进入模型可见文本。惰性导入 ideChatService，避免代理工具静态依赖大模块。
 */

import { getRequestContextValue } from '../../../../aiRuntime/core/requestContext';
import type { ToolRenderDetails } from '../../../../../../shared/ide/toolRenderDetails';
import { TOOL_RENDER_DETAILS_EVENT } from '../../../../../../shared/ide/toolRenderDetailsChannel';

/** 渲染细节推送参数 */
export interface ToolRenderDetailsPushInput {
  /** 关联用工具调用 id */
  toolCallId: string;
  /** 工具名（供渲染层兜底匹配） */
  toolName?: string;
  /** 归一化后的渲染细节 */
  details: ToolRenderDetails;
  /** 目标窗口 id（缺省读请求上下文） */
  yunaWinId?: string;
  /** 线程 id（缺省读请求上下文） */
  threadId?: string;
}

/**
 * 推送渲染细节事件（fire-and-forget：窗口缺失/通道异常静默，不影响工具结果）。
 * @param input 推送参数
 */
export function pushToolRenderDetailsEvent(input: ToolRenderDetailsPushInput): void {
  try {
    const yunaWinId = input.yunaWinId ?? getRequestContextValue<string>('yunaWinId');
    if (!yunaWinId) {
      return;
    }
    const threadId = input.threadId ?? getRequestContextValue<string>('threadId') ?? '';
    const payload: Record<string, unknown> = {
      type: TOOL_RENDER_DETAILS_EVENT,
      threadId,
      toolCallId: input.toolCallId,
      details: input.details,
      ...(input.toolName ? { name: input.toolName } : {}),
    };
    void import('../../../../aiRuntime/ide/chat/ideChatService')
      .then(({ pushIdeChatEvent }) => pushIdeChatEvent(yunaWinId, payload))
      .catch(() => undefined);
  } catch {
    // info 推送失败不影响工具结果（fire-and-forget）
  }
}
