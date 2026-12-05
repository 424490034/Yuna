/**
 * scheduledPromptExecutor — 定时提示投递编排
 *
 * 确保定时提示线程存在 → 无头轮执行提示词 → 返回结果；异常向上抛由服务收敛。
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  SCHEDULED_PROMPT_SANDBOX_DIR,
  SCHEDULED_PROMPT_THREAD_TITLE,
  SCHEDULED_PROMPT_WIN_ID,
} from './scheduledPromptConstants';
import type { ScheduledPromptServiceDeps } from './scheduledPromptServiceDeps';
import type { ScheduledPromptTask } from './scheduledPromptTypes';

/** 投递入参 */
export interface ExecuteScheduledPromptInput {
  /** 依赖 */
  deps: ScheduledPromptServiceDeps;
  /** 任务定义 */
  task: ScheduledPromptTask;
}

/** 投递结果 */
export interface ExecuteScheduledPromptResult {
  /** 是否成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
  /** 目标线程 id */
  threadId: string;
}

/** 执行一次定时提示投递 */
export async function executeScheduledPrompt(
  input: ExecuteScheduledPromptInput,
): Promise<ExecuteScheduledPromptResult> {
  const { deps, task } = input;
  const threadId = await ensurePromptThread(deps, task);
  const turn = await deps.runTurn({
    threadId,
    yunaWinId: SCHEDULED_PROMPT_WIN_ID,
    prompt: task.prompt,
  });
  return {
    ok: turn.ok,
    threadId,
    ...(turn.ok ? {} : { error: turn.error ?? '定时提示执行失败' }),
  };
}

/** 确保定时提示线程存在（复用存活线程，否则新建并命名） */
async function ensurePromptThread(
  deps: ScheduledPromptServiceDeps,
  task: ScheduledPromptTask,
): Promise<string> {
  if (task.threadId && (await deps.isThreadAlive(task.threadId))) {
    return task.threadId;
  }
  const root = path.join(deps.resolveUserDataDir(), SCHEDULED_PROMPT_SANDBOX_DIR);
  try {
    mkdirSync(root, { recursive: true });
  } catch {
    // info 目录创建失败由建会流程兜底
  }
  deps.registerWindowRoot(SCHEDULED_PROMPT_WIN_ID, root);
  const response = await deps.runChatRpcAction(
    'threads:create',
    [root],
    SCHEDULED_PROMPT_WIN_ID,
  );
  const threadId = typeof response.id === 'string' ? response.id : '';
  if (!response.ok || !threadId) {
    throw new Error(`定时提示线程创建失败: ${response.error ?? 'unknown'}`);
  }
  await deps
    .runChatRpcAction(
      'threads:rename',
      [threadId, SCHEDULED_PROMPT_THREAD_TITLE],
      SCHEDULED_PROMPT_WIN_ID,
    )
    .catch(() => undefined);
  return threadId;
}
