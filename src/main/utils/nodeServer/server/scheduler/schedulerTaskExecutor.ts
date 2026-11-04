/**
 * schedulerTaskExecutor — 单任务日报执行编排
 *
 * 拉取站点 → 确保日报线程 → 无头轮生成 → 推送渠道 → 记账与通知；
 * 依赖全部来自 SchedulerServiceDeps，便于单测注入。
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { dayKeyOf, resolveRunOutcome } from './schedulerCore';
import { applyRunRecord } from './schedulerServiceCore';
import {
  buildNotificationBody,
  buildPushText,
  buildSchedulerPrompt,
} from './reportComposer';
import {
  REPORT_THREAD_TITLE,
  SCHEDULER_SANDBOX_DIR,
  SCHEDULER_WIN_ID,
} from './schedulerConstants';
import type { SchedulerServiceDeps } from './schedulerServiceDeps';
import type {
  SchedulerRunRecord,
  SchedulerTask,
} from './schedulerTypes';

/** 执行入参 */
export interface ExecuteSchedulerTaskInput {
  /** 依赖 */
  deps: SchedulerServiceDeps;
  /** 任务定义 */
  task: SchedulerTask;
  /** 当前时间 */
  now: number;
  /** 命中的触发点（手动执行为 null） */
  occurrence: number | null;
}

/** 执行一次日报任务（异常内部收敛，不向上抛） */
export async function executeSchedulerTask(
  input: ExecuteSchedulerTaskInput,
): Promise<void> {
  const { deps, task, occurrence } = input;
  const startedAt = deps.now();
  let threadId = task.threadId;
  try {
    const results = await deps.fetchSites(task.sites);
    const hasData = results.some((item) => item.ok && item.items.length > 0);
    if (!hasData) {
      throw new Error('所有站点均未获取到数据');
    }
    threadId = await ensureReportThread(deps, task);
    const prompt = buildSchedulerPrompt({ task, now: startedAt, results });
    const turn = await deps.runTurn({
      threadId,
      yunaWinId: SCHEDULER_WIN_ID,
      prompt,
    });
    const outcome = resolveRunOutcome(turn);
    let pushStatus: SchedulerRunRecord['pushStatus'] = 'none';
    let pushError: string | null = null;
    if (outcome.status === 'completed' && task.pushTarget) {
      const push = await pushWithTimeout(deps, {
        target: task.pushTarget,
        text: buildPushText({ taskName: task.name, text: turn.text }),
      });
      pushStatus = push.status;
      pushError = push.error ?? null;
    }
    await recordRun(deps, task, {
      startedAt,
      status: outcome.status,
      error: outcome.error,
      textPreview: outcome.textPreview,
      pushStatus,
      pushError,
      threadId,
      occurrence,
    });
    notifyResult(deps, task, threadId, outcome.status, turn.text, outcome.error);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordRun(deps, task, {
      startedAt,
      status: 'failed',
      error: message,
      textPreview: '',
      pushStatus: 'none',
      pushError: null,
      threadId,
      occurrence,
    });
    notifyResult(deps, task, threadId, 'failed', '', message);
  }
}

/** 发送完成/失败桌面通知 */
function notifyResult(
  deps: SchedulerServiceDeps,
  task: SchedulerTask,
  threadId: string | null,
  status: 'completed' | 'failed',
  text: string,
  error: string | null,
): void {
  const onClick = threadId
    ? () => {
        void deps.focusThread(threadId);
      }
    : undefined;
  deps.notify({
    title: task.name,
    body: buildNotificationBody({ status, text, error }),
    ...(onClick ? { onClick } : {}),
  });
}

/** 推送超时上限 */
const PUSH_TIMEOUT_MS = 20_000;

/** 推送日报（超时视为失败，避免任务永久占用运行态） */
async function pushWithTimeout(
  deps: SchedulerServiceDeps,
  params: { target: NonNullable<SchedulerTask['pushTarget']>; text: string },
): Promise<{ status: 'sent' | 'failed' | 'skipped'; error?: string }> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      deps.pushReport(params),
      new Promise<{ status: 'failed'; error: string }>((resolve) => {
        timer = setTimeout(() => {
          resolve({ status: 'failed', error: '推送超时' });
        }, PUSH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/** 写入运行记账（任务已删除时跳过，避免复活） */
async function recordRun(
  deps: SchedulerServiceDeps,
  task: SchedulerTask,
  params: {
    startedAt: number;
    status: 'completed' | 'failed';
    error: string | null;
    textPreview: string;
    pushStatus: SchedulerRunRecord['pushStatus'];
    pushError: string | null;
    threadId: string | null;
    occurrence: number | null;
  },
): Promise<void> {
  const current = await deps.store.getById(task.id);
  if (!current) {
    return;
  }
  const now = deps.now();
  const record: SchedulerRunRecord = {
    startedAt: params.startedAt,
    finishedAt: now,
    status: params.status,
    error: params.error,
    pushStatus: params.pushStatus,
    pushError: params.pushError,
    textPreview: params.textPreview,
  };
  await deps.store.upsert(
    applyRunRecord({
      task: current,
      record,
      now,
      threadId: params.threadId,
      dayKey: dayKeyOf(params.occurrence ?? now),
    }),
  );
}

/** 确保日报线程存在（复用存活线程，否则新建并命名） */
async function ensureReportThread(
  deps: SchedulerServiceDeps,
  task: SchedulerTask,
): Promise<string> {
  if (task.threadId && (await deps.isThreadAlive(task.threadId))) {
    return task.threadId;
  }
  const root = path.join(deps.resolveUserDataDir(), SCHEDULER_SANDBOX_DIR);
  try {
    mkdirSync(root, { recursive: true });
  } catch {
    // info 目录创建失败由建会流程兜底
  }
  deps.registerWindowRoot(SCHEDULER_WIN_ID, root);
  const response = await deps.runChatRpcAction(
    'threads:create',
    [root],
    SCHEDULER_WIN_ID,
  );
  const threadId = typeof response.id === 'string' ? response.id : '';
  if (!response.ok || !threadId) {
    throw new Error(`日报线程创建失败: ${response.error ?? 'unknown'}`);
  }
  await deps
    .runChatRpcAction(
      'threads:rename',
      [threadId, REPORT_THREAD_TITLE],
      SCHEDULER_WIN_ID,
    )
    .catch(() => undefined);
  const latest = await deps.store.getById(task.id);
  if (latest) {
    await deps.store.upsert({ ...latest, threadId, updatedAt: deps.now() });
  }
  return threadId;
}
