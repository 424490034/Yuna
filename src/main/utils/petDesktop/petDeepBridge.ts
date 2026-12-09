// info 桌宠深度联动事件消费：订阅内核既有汇聚点（零侵入），映射为桌宠细粒度事件
// info 数据源：addIdeChatEventObserver（工具/轮次/交互门全量流）+ runtimeEvents（轮次开始/结束含耗时用量）
// info + broadcastToYunaWindows 的 gitCommand 广播（提交里程碑）——全部为主进程内订阅，无新增内核埋点

import { aiLogger } from '../logger';
import { runtimeEvents } from '../aiRuntime/ide/chat/runtimeObservabilityHost';
import { addIdeChatEventObserver } from '../aiRuntime/ide/chat/ideChatService';
import { readSnapshot } from '../nodeServer/server/ideAsync/chatRpc';
import type { PetIdeEvent } from './petIdeEventBridge';
import { isPetChatThreadId } from './petThreadConstants';

/** 事件转发目标（桌宠窗口推送；由 petIdeEventBridge 注入避免循环依赖） */
let emitPetEvent: ((event: PetIdeEvent) => void) | null = null;

/** 订阅标记（幂等） */
let subscribed = false;

/** 工具耗时配对表（toolCallId → 开始时间戳） */
const toolStartAt = new Map<string, number>();

/** 工具耗时配对表容量上限（防泄漏） */
const TOOL_TRACK_LIMIT = 200;

/** 取当前时间戳 */
const now = (): number => Date.now();

/** 从 args JSON 提取摘要（path/command/pattern 等首字段，截断） */
const summarizeArgs = (args: unknown): string => {
  if (typeof args !== 'string' || !args.trim()) {
    return '';
  }
  try {
    const parsed: unknown = JSON.parse(args);
    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>;
      for (const key of ['path', 'file_path', 'command', 'pattern', 'query', 'url', 'description']) {
        const value = rec[key];
        if (typeof value === 'string' && value.trim()) {
          return value.trim().slice(0, 60);
        }
      }
    }
  } catch {
    // info 非 JSON args 退化截断原文
  }
  return args.trim().slice(0, 60);
};

/** 工具展示名归一（内核工具名 → 桌宠气泡文案） */
const TOOL_LABELS: Record<string, string> = {
  write_file: '写文件',
  edit_file: '改文件',
  apply_patch: '改文件',
  read_file: '读文件',
  run_command: '跑命令',
  search_workspace: '搜索',
  grep: '搜索',
  glob: '找文件',
  read: '读文件',
  write: '写文件',
  edit: '改文件',
  bash: '跑命令',
  TaskCreate: '派子任务',
  web_search: '上网搜',
  ask: '问你问题',
};

/** 工具名 → 展示名（未知工具回退原名） */
const toolLabel = (name: string): string => TOOL_LABELS[name] ?? name;

/** 截断文本 */
const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text;

/** chat 事件负载最小形状（观察者收全量流，按 type 分发） */
type ChatEventLike = {
  type?: string;
  threadId?: string;
  name?: string;
  args?: unknown;
  result?: unknown;
  success?: boolean;
  toolCallId?: string;
  error?: unknown;
};

/** 判定可用线程 id */
const threadIdOf = (event: ChatEventLike): string =>
  typeof event.threadId === 'string' ? event.threadId : '';

/** 读线程标题（从快照取，失败回退线程 id） */
const titleOf = (threadId: string): string => {
  try {
    const thread = readSnapshot().threads.find((t) => t.id === threadId);
    return truncate(thread?.title ?? '', 40) || threadId;
  } catch {
    return threadId;
  }
};

/**
 * 启动深度联动订阅（幂等；由 petIdeEventBridge 的 initPetIdeEventBridge 调用）
 * @param emit 桌宠事件发射函数（petIdeEventBridge 的 pushEvent）
 */
export function initPetDeepBridge(emit: (event: PetIdeEvent) => void): void {
  if (subscribed) {
    return;
  }
  subscribed = true;
  emitPetEvent = emit;
  // info 订阅 chat 事件全局观察者：工具级事件 + 交互门（等待输入/审批）+ 轮次失败
  addIdeChatEventObserver((payload) => {
    const event = payload as ChatEventLike;
    if (!event || typeof event.type !== 'string') {
      return;
    }
    const threadId = threadIdOf(event);
    // info 桌宠自身对话/碎碎念线程（pet-desktop-*）不是 IDE 工作：
    // info 其工具/交互门/失败事件不得映射为工作联动，避免覆盖对话/碎碎念气泡
    if (threadId && isPetChatThreadId(threadId)) {
      return;
    }
    switch (event.type) {
      case 'tool_call': {
        // info 工具开始（记录开始时间；派子任务工具不播细节避免与子代理气泡重复）
        const toolName = typeof event.name === 'string' ? event.name : '';
        if (!threadId || !toolName || toolName === 'TaskCreate') {
          return;
        }
        if (typeof event.toolCallId === 'string') {
          toolStartAt.set(event.toolCallId, now());
          if (toolStartAt.size > TOOL_TRACK_LIMIT) {
            const oldest = toolStartAt.keys().next().value;
            if (oldest !== undefined) {
              toolStartAt.delete(oldest);
            }
          }
        }
        emitPetEvent?.({
          type: 'tool-event',
          threadId,
          phase: 'start',
          toolName,
          toolLabel: toolLabel(toolName),
          summary: summarizeArgs(event.args),
        });
        return;
      }
      case 'tool_result': {
        // info 工具结束（成功/失败；配对算耗时）
        const toolName = typeof event.name === 'string' ? event.name : '';
        if (!threadId || !toolName || toolName === 'TaskCreate') {
          return;
        }
        const startedAt =
          typeof event.toolCallId === 'string' ? toolStartAt.get(event.toolCallId) : undefined;
        if (typeof event.toolCallId === 'string') {
          toolStartAt.delete(event.toolCallId);
        }
        emitPetEvent?.({
          type: 'tool-event',
          threadId,
          phase: event.success === false ? 'fail' : 'done',
          toolName,
          toolLabel: toolLabel(toolName),
          summary: '',
          ...(startedAt !== undefined ? { durationMs: now() - startedAt } : {}),
        });
        return;
      }
      case 'user_input_request': {
        // info 等待用户输入（内核交互门直推，比轮询快）
        if (!threadId) {
          return;
        }
        emitPetEvent?.({
          type: 'interaction',
          threadId,
          kind: 'input',
          title: titleOf(threadId),
        });
        return;
      }
      case 'tool_approval_request': {
        // info 工具审批门（需要用户确认）
        if (!threadId) {
          return;
        }
        emitPetEvent?.({
          type: 'interaction',
          threadId,
          kind: 'approval',
          title: titleOf(threadId),
        });
        return;
      }
      case 'error': {
        // info 轮次失败（错误安慰）
        if (!threadId) {
          return;
        }
        const errorText =
          typeof event.error === 'string'
            ? event.error
            : typeof event.error === 'object' && event.error !== null
              ? String((event.error as { message?: unknown }).message ?? '')
              : '';
        emitPetEvent?.({
          type: 'turn-failed',
          threadId,
          title: titleOf(threadId),
          error: truncate(errorText, 80),
        });
        return;
      }
      default:
        return;
    }
  });

  // info 订阅 runtimeEvents 轮次事件：里程碑用时统计备用（work-start/end 主链路仍走轮询聚合，避免双事件源冲突）
  runtimeEvents.on('chat.turn.end', (payload) => {
    const data = payload as { threadId?: string; durationMs?: number } | null;
    if (data?.threadId) {
      aiLogger.info(
        `[petDeepBridge] 轮结束 ${data.threadId} ${data.durationMs ?? '?'}ms`,
      );
    }
  });
}

/** git commit 里程碑发射（gitRpc 成功点调用；未初始化时静默丢弃） */
export function emitPetGitCommit(message: string, _repoPath: string): void {
  emitPetEvent?.({
    type: 'milestone',
    kind: 'git-commit',
    text: truncate(message, 60),
    threadId: null,
  });
}
