/**
 * 应用退出闸门接线：退出前钩子询问 + 轮次/子代理/隔离任务/终端排水。
 *
 * 口径：
 * - 未启用钩子或无已注册工作区时不询问，直接进入排水；
 * - 退出前钩子沿用工作区钩子的启用与审批门，异常不阻断退出；
 * - 钩子否决时弹出交互确认：取消退出（默认）或仍然退出；二次退出/总超时视为跳过钩子；
 * - 排水阶段按 轮次 → 子代理 → 隔离任务 → 终端 串行执行；
 * - 全部阶段使用同一个总超时，超时由主进程强制退出。
 */

import { BrowserWindow, dialog } from 'electron';
import log from 'electron-log';
import {
  SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS,
  ShutdownGate,
  type ShutdownDrainStage,
} from './shutdownGateCore';
import {
  buildPreShutdownVetoDialog,
  resolvePreShutdownVetoDecision,
  type PreShutdownVetoInfo,
} from './preShutdownVetoCore';

/** 退出排水总超时（毫秒） */
export const SHUTDOWN_TOTAL_TIMEOUT_MS = SHUTDOWN_GATE_DEFAULT_TIMEOUT_MS;

/** 退出前钩子会话 id */
const SHUTDOWN_HOOK_SESSION_ID = 'app-shutdown';

/**
 * 收集当前已注册工作区根（去重）
 *
 * @returns 工作区根列表
 */
async function collectWorkspaceRoots(): Promise<string[]> {
  const { listRegisteredWindowRoots, readIdeRootForWindow } = await import(
    './nodeServer/server/ideAsync/workspaceWindowRoots'
  );
  const roots = new Set<string>();
  for (const entry of listRegisteredWindowRoots()) {
    roots.add(entry.root);
  }
  const fallback = readIdeRootForWindow();
  if (fallback) {
    roots.add(fallback);
  }
  return [...roots];
}

/**
 * 弹出退出前钩子否决确认框，由用户选择取消退出或仍然退出
 *
 * @param params 否决信息与中止信号（二次退出或总超时触发）
 * @returns true=仍然退出；false=取消退出
 */
async function confirmPreShutdownVeto(params: {
  info: PreShutdownVetoInfo;
  signal: AbortSignal;
}): Promise<boolean> {
  // info 询问已被中止（二次退出/总超时）：直接放行退出，跳过剩余钩子
  if (params.signal.aborted) {
    return true;
  }
  const win =
    BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  if (!win || win.isDestroyed()) {
    // info 无可交互窗口时保持取消语义，由调用方按「无窗口」策略收口
    return false;
  }
  const spec = buildPreShutdownVetoDialog(params.info);
  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<'aborted'>((resolve) => {
    onAbort = (): void => resolve('aborted');
    params.signal.addEventListener('abort', onAbort, { once: true });
  });
  const dialogPromise = dialog.showMessageBox(win, {
    type: 'warning',
    title: spec.title,
    message: spec.message,
    detail: spec.detail,
    buttons: spec.buttons,
    defaultId: spec.defaultId,
    cancelId: spec.cancelId,
    noLink: true,
  });
  const outcome = await Promise.race([
    dialogPromise.then((result) => ({
      kind: 'response' as const,
      response: result.response,
    })),
    abortPromise.then(() => ({ kind: 'aborted' as const })),
  ]);
  if (onAbort) {
    params.signal.removeEventListener('abort', onAbort);
  }
  if (outcome.kind === 'aborted') {
    return true;
  }
  // info 仅明确点击「仍然退出」才放行，其余响应一律按取消处理
  return resolvePreShutdownVetoDecision(outcome.response) === 'force';
}

/**
 * 询问退出前钩子：任一工作区钩子显式拒绝即等待用户交互裁决
 *
 * @param signal 中止信号（二次退出或总超时触发）
 * @returns 是否允许退出
 */
async function askPreShutdownHooks(signal: AbortSignal): Promise<boolean> {
  try {
    const { readAgentSettingsSnapshot } = await import(
      './aiRuntime/ide/chat/ideChatService'
    );
    if (readAgentSettingsSnapshot().hooksEnabled !== true) {
      return true;
    }
    const roots = await collectWorkspaceRoots();
    if (roots.length === 0) {
      return true;
    }
    const {
      readWorkspaceHooksConfig,
      isWorkspaceHooksApproved,
      runPreShutdownHooks,
    } = await import('./aiRuntime/ide/hooks/hooksService');
    for (const workspaceRoot of roots) {
      if (signal.aborted) {
        return true;
      }
      const config = await readWorkspaceHooksConfig(workspaceRoot);
      const entries = config.config.hooks.filter(
        (hook) => hook.enabled && hook.kind === 'pre-shutdown',
      );
      if (entries.length === 0) {
        continue;
      }
      const approved = await isWorkspaceHooksApproved({
        workspaceRoot,
        configHash: config.configHash,
      });
      if (!approved) {
        // info 未审批的钩子保持不执行，沿用既有钩子安全门
        continue;
      }
      const result = await runPreShutdownHooks({
        workspaceRoot,
        sessionId: SHUTDOWN_HOOK_SESSION_ID,
        config: config.config,
        signal,
      });
      if (result.errors.length > 0) {
        log.warn('[shutdown] 退出前钩子执行异常', result.errors);
      }
      if (!result.allowed && !signal.aborted) {
        log.info(
          `[shutdown] 退出前钩子请求取消退出: ${result.blockedBy ?? 'unknown'} ${
            result.reason ?? ''
          }`.trim(),
        );
        // info 交互裁决：用户可确认仍然退出，阻断不再静默取消
        const info: PreShutdownVetoInfo = {
          ...(result.blockedBy ? { blockedBy: result.blockedBy } : {}),
          ...(result.reason ? { reason: result.reason } : {}),
        };
        return confirmPreShutdownVeto({ info, signal });
      }
    }
    return true;
  } catch (error) {
    // info 钩子接线异常不阻断退出
    log.warn(
      `[shutdown] 退出前钩子询问失败: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return true;
  }
}

/** 排水阶段：中止并等待运行中的对话轮 */
async function drainRunningTurns(signal: AbortSignal): Promise<void> {
  const { abortAllIdeChatTurns, waitForIdeChatTurnsIdle } = await import(
    './aiRuntime/ide/chat/ideChatService'
  );
  abortAllIdeChatTurns('应用退出');
  await waitForIdeChatTurnsIdle(signal);
}

/** 排水阶段：中止并等待运行中的子代理任务 */
async function drainSubAgentTasks(signal: AbortSignal): Promise<void> {
  const { stopAllSubAgentTasks, waitForSubAgentTasksIdle } = await import(
    './aiRuntime/ide/chat/ideChatService'
  );
  stopAllSubAgentTasks('应用退出');
  await waitForSubAgentTasksIdle(signal);
}

/** 排水阶段：收尾隔离工作树并等待在途 finalize */
async function drainIsolatedWorktrees(signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return;
  }
  const { finalizeActiveWorktreesOnShutdown } = await import(
    './aiRuntime/ide/chat/ideChatService'
  );
  await finalizeActiveWorktreesOnShutdown();
}

/** 排水阶段：终端前台进程 TERM→KILL 收尾 */
async function drainTerminalSessions(signal: AbortSignal): Promise<void> {
  const { terminalSessionManager } = await import('./terminalSession/manager');
  const terminated = await terminalSessionManager.drainAll({ signal });
  if (terminated > 0) {
    log.info(`[shutdown] 终端会话已收尾: count=${terminated}`);
  }
}

/** 固定排水阶段（顺序即退出排水的先后关系） */
function createDrainStages(): ShutdownDrainStage[] {
  return [
    { name: 'turns', run: drainRunningTurns },
    { name: 'subagents', run: drainSubAgentTasks },
    { name: 'isolated', run: drainIsolatedWorktrees },
    { name: 'terminals', run: drainTerminalSessions },
  ];
}

/**
 * 创建生产退出闸门
 *
 * @returns 退出闸门实例
 */
export function createShutdownGate(): ShutdownGate {
  return new ShutdownGate({
    ask: askPreShutdownHooks,
    stages: createDrainStages(),
    timeoutMs: SHUTDOWN_TOTAL_TIMEOUT_MS,
    onTimeout: (info) => {
      log.error(`[shutdown] ${info.reason}`);
    },
    onStageError: (stageName, error) => {
      log.warn(
        `[shutdown] 排水阶段失败: ${stageName} ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    },
  });
}
