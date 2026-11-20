/**
 * cleanseSubagentBridge — cleanse 修复子代理派发桥
 *
 * 口径：动态加载 ideChatService 的 TaskCreate 派发路径（buildIdeToolSet 产物），
 * 以修复任务书派发后台子代理并等待其终态回收产出；
 * 失败/中止均收敛为 {ok:false,error}（账目由 dispatchCore 记）。
 * 动态加载的原因：cleanse 纯核与单测须脱离主进程重依赖图。
 */

import {
  buildIdeToolSet,
  isSubAgentTaskActive,
  getSubAgentTaskStatus,
  listSubAgentSnapshotViews,
  sendSubAgentTaskInput,
} from '../chat/ideChatService';
import { formatDiagnosticContext } from './dispatchCore';
import type { TaskCreateLike } from './cleanseSubagentTypes';
import type { CleanseDiagnostic } from './types';

/** 轮询等待子代理终态的单次间隔（毫秒） */
const POLL_INTERVAL_MS = 500;

/** 轮询等待上限（毫秒；批次级兜底防悬挂） */
const POLL_TIMEOUT_MS = 30 * 60_000;

/**
 * 派发一次 cleanse 修复子代理并等待终态
 *
 * @param request 修复任务书与工作区/线程
 * @returns 产出文本或失败原因
 */
export async function dispatchCleanseSubagent(
  request: {
    prompt: string;
    workspaceRoot: string;
    threadId: string;
    batchIndex: number;
  },
  hooks?: { onTaskCreated?: (taskId: string) => void },
): Promise<{ ok: boolean; output?: string; taskId?: string; error?: string }> {
  const tools = await buildIdeToolSet(request.workspaceRoot, request.threadId);
  const taskCreate = (tools as Record<string, unknown>)['TaskCreate'] as TaskCreateLike | undefined;
  if (typeof taskCreate?.execute !== 'function') {
    return { ok: false, error: 'TaskCreate 工具不可用（缺工作区或线程）' };
  }
  const beforeIds = new Set(listSubAgentSnapshotViews(request.threadId).map((view) => view.id));
  const reply = await taskCreate.execute({ prompt: request.prompt }, { toolCallId: `cleanse-${request.batchIndex}-${Date.now()}` });
  if (reply.startsWith('error:')) {
    return { ok: false, error: reply };
  }
  // info 新任务 id：以派发前后快照差集识别（TaskCreate 返回文本不含结构化 id）
  const created = listSubAgentSnapshotViews(request.threadId).find((view) => !beforeIds.has(view.id));
  const taskId = created?.id;
  if (!taskId) {
    // info 未识别到新任务：按派发受理处理（结果不可回收按失败回收，不悬挂）
    return { ok: false, error: '子代理任务创建未确认' };
  }
  // info 任务创建即回传 taskId：迟到诊断可经真实消息队列 steer 原代理
  hooks?.onTaskCreated?.(taskId);
  const settled = await waitForSubagentSettled(taskId);
  if (!settled.ok) {
    return { ok: false, taskId, error: settled.error };
  }
  const view = listSubAgentSnapshotViews(request.threadId).find((item) => item.id === taskId);
  return { ok: true, taskId, output: view?.lastResultSummary ?? '' };
}

/**
 * 向仍运行的 cleanse 子代理投递迟到诊断（同文件粘性 steer）
 *
 * @param taskId 原代理任务 id
 * @param diagnostics 迟到诊断
 * @returns 是否成功入队
 */
export async function sendCleanseFollowUp(
  taskId: string,
  diagnostics: readonly CleanseDiagnostic[],
): Promise<boolean> {
  if (diagnostics.length === 0) {
    return false;
  }
  const lines = [
    '# 同文件新增诊断（继续在当前任务内修复，不要另起提交）',
    '',
    ...diagnostics.map(formatDiagnosticContext),
    '',
    '## 约束',
    '- 只修改诊断指明的行及其必要局部上下文，禁止无关重构',
    '- 禁止执行任何提交动作（git add / git commit / git push / 创建分支）',
  ];
  const queued = sendSubAgentTaskInput(taskId, lines.join('\n'), false);
  return queued.ok === true;
}

/**
 * 轮询等待子代理进入终态（completed/failed/stopped）
 *
 * @param taskId 子代理任务 id
 * @returns 终态结论（失败带原因）
 */
async function waitForSubagentSettled(taskId: string): Promise<{ ok: boolean; error?: string }> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    const status = getSubAgentTaskStatus(taskId);
    if (status === 'completed') {
      return { ok: true };
    }
    if (status === 'failed') {
      return { ok: false, error: '子代理执行失败' };
    }
    if (status === 'stopped') {
      return { ok: false, error: '子代理已被停止' };
    }
    if (Date.now() >= deadline) {
      return { ok: false, error: '子代理执行超时' };
    }
    if (!isSubAgentTaskActive(taskId) && status !== 'running' && status !== 'waiting_input') {
      // 状态已消失（线程清理）：按失败回收
      return { ok: false, error: '子代理任务已消失' };
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }
}
