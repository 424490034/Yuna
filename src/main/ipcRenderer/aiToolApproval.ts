// info 审批 IPC Handler — F36 工具审批的统一 IPC 通道
// info 使用单一通道 ai:tool-approval:respond，内部双路径分发：
// info   路径1: Agent 工具 → ToolApprovalRegistry.dispatch()（阻塞 Promise）
// info   路径2: MCP 工具 → applyApprovalDecisions + continue-conversation
// info 废弃旧通道 AIInteractiveToolConfirm / AIInteractiveToolResult

import { ipcMain } from 'electron';
import type { ToolApprovalRespondPayload } from '../utils/ai/tools/_shared/approvalTypes';
import { aiLogger } from '../utils/logger';
import { notifyApprovalComplete } from '../utils/aiRuntime/core/tools/approvalWaiter';

// info 审批响应 IPC 通道名称（F36 统一通道）
export const AI_TOOL_APPROVAL_RESPOND = 'ai:tool-approval:respond';

// info 审批注册表引用（延迟注入，避免循环依赖）
let approvalRegistry: {
  dispatch: (approvalId: string, decision: { approved: boolean; reason?: string; updatedInput?: Record<string, unknown> }) => boolean;
} | null = null;

let continueConversationHandler: ((payload: ToolApprovalRespondPayload) => Promise<void>) | null = null;

// info 注入审批注册表实例（由 tools/index.ts 初始化时调用）
export function setApprovalRegistry(registry: typeof approvalRegistry): void {
  approvalRegistry = registry;
}

// info 注入 continue-conversation 处理器
export function setContinueConversationHandler(handler: typeof continueConversationHandler): void {
  continueConversationHandler = handler;
}

// info 获取 continue-conversation 处理器（供 approvalCompletionHandler 注册条目的 resolve 回调使用）
export function getContinueConversationHandler(): typeof continueConversationHandler {
  return continueConversationHandler;
}

// info 验证审批响应载荷的完整性
function validatePayload(raw: unknown): ToolApprovalRespondPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.approvalId !== 'string' || !p.approvalId) return null;
  if (typeof p.approved !== 'boolean') return null;
  return {
    approvalId: p.approvalId,
    approved: p.approved,
    reason: typeof p.reason === 'string' ? p.reason : undefined,
    updatedInput: typeof p.updatedInput === 'object' && p.updatedInput !== null
      ? p.updatedInput as Record<string, unknown>
      : undefined,
    topicId: typeof p.topicId === 'string' ? p.topicId : undefined,
    anchorId: typeof p.anchorId === 'string' ? p.anchorId : undefined,
    // info B-P1-2: 透传 toolName/toolArgs — 前端审批卡片持有调用信息，
    // info 续跑轮次据此主动执行工具，避免"决策缺参 → 工具不执行 → 结果不回填 → 二次弹审批"
    toolName: typeof p.toolName === 'string' ? p.toolName : undefined,
    toolArgs:
      typeof p.toolArgs === 'object' && p.toolArgs !== null
        ? p.toolArgs as Record<string, unknown>
        : undefined,
  };
}

// info 注册审批 IPC 处理器
export function registerAIToolApprovalHandler(): void {
  // info 检查是否已注册（幂等）
  if (ipcMain.eventNames().includes(AI_TOOL_APPROVAL_RESPOND)) {
    return;
  }

  ipcMain.handle(
    AI_TOOL_APPROVAL_RESPOND,
    async (_event, rawPayload: unknown) => {
      const payload = validatePayload(rawPayload);
      if (!payload) {
        aiLogger.warn('[aiToolApproval] 无效的审批响应载荷');
        return { ok: false, error: '无效的审批响应载荷' };
      }

      aiLogger.info(
        `[aiToolApproval] 收到审批响应: approvalId=${payload.approvalId}, approved=${payload.approved}, topicId=${payload.topicId ?? '无'}`,
      );

      // info 优先通知 SSE 流等待器（Terminal/Edge SSE handler 的 while 循环）
      // info 对齐 AI SDK v6 isApprovalNeeded 语义：needsApproval 立即返回 true 后，SSE handler 主动 registerApprovalWaiter
      // info 此路径下不依赖 ToolApprovalRegistry 注册条目（consumeStream 未走时也能正常 resume）
      if (payload.topicId) {
        const waiterResolved = notifyApprovalComplete(payload.topicId, {
          approved: payload.approved,
          reason: payload.reason,
          updatedInput: payload.updatedInput,
        });
        if (waiterResolved) {
          aiLogger.info(
            `[aiToolApproval] 等待器路径: topicId=${payload.topicId} waiter 已 resolve`,
          );
          return { ok: true };
        }
      }

      // info 路径1: Agent 工具 — 尝试 ToolApprovalRegistry.dispatch()（consumeStream 注册的条目）
      if (approvalRegistry) {
        const dispatched = approvalRegistry.dispatch(payload.approvalId, {
          approved: payload.approved,
          reason: payload.reason,
          updatedInput: payload.updatedInput,
        });

        if (dispatched) {
          aiLogger.info(
            `[aiToolApproval] 路径1(Agent): approvalId=${payload.approvalId} dispatch 成功`,
          );
          return { ok: true };
        }
      }

      // info 路径2: MCP 工具 / Desktop/Wallpaper 批处理模式 — 走 continue-conversation
      if (continueConversationHandler && payload.topicId) {
        aiLogger.info(
          `[aiToolApproval] 路径2(MCP/Desktop/Wallpaper): topicId=${payload.topicId}, anchorId=${payload.anchorId}`,
        );
        await continueConversationHandler(payload);
        return { ok: true };
      }

      aiLogger.warn(
        `[aiToolApproval] 无法处理审批响应: approvalId=${payload.approvalId}, 没有匹配的等待器/注册表条目且 continueConversationHandler 未就绪`,
      );
      return { ok: false, error: '未找到匹配的审批条目' };
    },
  );

  aiLogger.info('[aiToolApproval] IPC 处理器已注册: ai:tool-approval:respond');
}
