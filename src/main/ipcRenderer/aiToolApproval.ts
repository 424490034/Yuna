// info 审批 IPC Handler — F36 工具审批的统一 IPC 通道
// info 使用单一通道 ai:tool-approval:respond，内部双路径分发：
// info   路径1: Agent 工具 → ToolApprovalRegistry.dispatch()（阻塞 Promise）
// info   路径2: MCP 工具 → applyApprovalDecisions + continue-conversation
// info 废弃旧通道 AIInteractiveToolConfirm / AIInteractiveToolResult

import { ipcMain } from 'electron';
import type { ToolApprovalRespondPayload } from '../utils/ai/tools/_shared/approvalTypes';
import { aiLogger } from '../utils/logger';
import { notifyApprovalComplete } from '../utils/aiRuntime/core/tools/approvalWaiter';
import { markApprovalForSession } from '../utils/aiRuntime/core/tools/approvalSessionMemory';

// info 审批响应 IPC 通道名称（F36 统一通道）
export const AI_TOOL_APPROVAL_RESPOND = 'ai:tool-approval:respond';

// info 审批注册表引用（延迟注入，避免循环依赖）
// info getPending 可选：approve-for-session 会话记忆在载荷缺工具名时回退条目快照
let approvalRegistry: {
  dispatch: (
    approvalId: string,
    decision: {
      approved: boolean;
      reason?: string;
      updatedInput?: Record<string, unknown>;
    },
  ) => boolean;
  getPending?: (
    approvalId: string,
  ) =>
    | {
        toolName: string;
        originalInput: Record<string, unknown>;
      }
    | undefined;
} | null = null;

let continueConversationHandler:
  ((payload: ToolApprovalRespondPayload) => Promise<boolean>) | null = null;

// info 注入审批注册表实例（由 tools/index.ts 初始化时调用）
export function setApprovalRegistry(registry: typeof approvalRegistry): void {
  approvalRegistry = registry;
}

// info 注入 continue-conversation 处理器
export function setContinueConversationHandler(
  handler: typeof continueConversationHandler,
): void {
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
    updatedInput:
      typeof p.updatedInput === 'object' && p.updatedInput !== null
        ? (p.updatedInput as Record<string, unknown>)
        : undefined,
    topicId: typeof p.topicId === 'string' ? p.topicId : undefined,
    anchorId: typeof p.anchorId === 'string' ? p.anchorId : undefined,
    // info B-P1-2: 透传 toolName/toolArgs — 前端审批卡片持有调用信息，
    // info 续跑轮次据此主动执行工具，避免"决策缺参 → 工具不执行 → 结果不回填 → 二次弹审批"
    toolName: typeof p.toolName === 'string' ? p.toolName : undefined,
    toolArgs:
      typeof p.toolArgs === 'object' && p.toolArgs !== null
        ? (p.toolArgs as Record<string, unknown>)
        : undefined,
    scope: p.scope === 'session' ? 'session' : undefined,
  };
}

// info 记录会话范围审批（approve-for-session 数据面）
// info 载荷缺工具名时回退注册表条目快照（registry 路径由条目携带工具名与入参）
function recordSessionScopeApproval(payload: ToolApprovalRespondPayload): void {
  if (!payload.approved || payload.scope !== 'session' || !payload.topicId) {
    return;
  }
  const pendingEntry = payload.toolName
    ? undefined
    : approvalRegistry?.getPending?.(payload.approvalId);
  const toolName = payload.toolName ?? pendingEntry?.toolName ?? '';
  if (!toolName) {
    return;
  }
  markApprovalForSession(
    payload.topicId,
    toolName,
    payload.toolArgs ?? pendingEntry?.originalInput,
  );
  aiLogger.info(
    `[aiToolApproval] 会话范围审批已记忆: topicId=${payload.topicId}, tool=${toolName}`,
  );
}

// info 审批响应统一决策 — IPC handler（ai:tool-approval:respond）与 HTTP 审批端点
// info（/ai/stream/approval）共用的单一决策实现，保证两通道语义一致
// info 返回匹配通道：waiter（SSE 等待器前缀兼容）/ registry（agent-session 审批注册表）/
// info conversation（MCP continue-conversation）/ none（全 miss）
export async function resolveApprovalRespondPayload(
  payload: ToolApprovalRespondPayload,
): Promise<{
  ok: boolean;
  matched: 'waiter' | 'registry' | 'conversation' | 'none';
}> {
  // info approve-for-session：会话范围决策先记录记忆键（三条路径共用，命中后免审批）
  recordSessionScopeApproval(payload);

  // info 路径 0（最优先）：topicId 存在时唤醒 SSE 等待器
  // info topicId 兼容三种体系：精确 / edge:<id>（统一流 Edge waiter）/ agent-session:<id>（预留对称）
  // info 渲染端 respondApproval 传裸 chatId，而统一流 waiter key 为 edge:<chatId>，需前缀变体回退
  if (payload.topicId) {
    const waiterCandidates = [
      payload.topicId,
      `edge:${payload.topicId}`,
      `agent-session:${payload.topicId}`,
    ];
    for (const candidate of waiterCandidates) {
      const waiterResolved = notifyApprovalComplete(candidate, {
        approved: payload.approved,
        reason: payload.reason,
        updatedInput: payload.updatedInput,
      });
      if (waiterResolved) {
        aiLogger.info(
          `[aiToolApproval] 等待器路径: topicId=${candidate} waiter 已 resolve`,
        );
        return { ok: true, matched: 'waiter' };
      }
    }
  }

  // info 路径 1: Agent 工具 — 尝试 ToolApprovalRegistry.dispatch()（consumeStream 注册的条目）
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
      return { ok: true, matched: 'registry' };
    }
  }

  // info 路径 2: MCP 工具 / Desktop/Wallpaper 批处理模式 — 走 continue-conversation
  // info handler 返回是否真实命中（会话存在且恢复动作已执行），未命中不得静默成功
  if (continueConversationHandler && payload.topicId) {
    aiLogger.info(
      `[aiToolApproval] 路径2(MCP/Desktop/Wallpaper): topicId=${payload.topicId}, anchorId=${payload.anchorId}`,
    );
    const handled = await continueConversationHandler(payload);
    if (handled) {
      return { ok: true, matched: 'conversation' };
    }
  }

  aiLogger.warn(
    `[aiToolApproval] 无法处理审批响应: approvalId=${payload.approvalId}, 没有匹配的等待器/注册表条目且 continueConversationHandler 未就绪`,
  );
  return { ok: false, matched: 'none' };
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

      // info 双通道共用决策函数（IPC 与 HTTP /ai/stream/approval 语义一致）
      const result = await resolveApprovalRespondPayload(payload);
      return result.ok ? { ok: true } : { ok: false, error: '未找到匹配的审批条目' };
    },
  );

  aiLogger.info('[aiToolApproval] IPC 处理器已注册: ai:tool-approval:respond');
}
