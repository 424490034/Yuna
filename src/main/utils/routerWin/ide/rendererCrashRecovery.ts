/**
 * rendererCrashRecovery — 窗口渲染进程崩溃处理（结构化日志 + 自动重载 + 反复崩溃提示）。
 *
 * 口径：
 * - 监听 app 'render-process-gone'，解析窗口身份（yunaWinId / surface / url）并落结构化日志
 *   （附该窗口最近的内存遥测样本，供 OOM 崩溃回溯）；
 * - 首次（时间窗内）崩溃自动重新加载窗口并给出提示；短时间反复崩溃不再自动重载，改为弹窗让用户选择
 *   重新加载或关闭窗口，防止 OOM 重载循环；
 * - 应用退出中（isYunaQuitInProgress）或 clean-exit 不触发重载；
 * - 核心逻辑以依赖注入实现，可脱离 Electron 单测。
 */

import { app, BrowserWindow, dialog } from 'electron';
import { errorLogger } from '../../logger';
import type { RendererMemorySample } from '../../aiRuntime/perf/rendererMemoryTelemetry';
import { readRecentRendererMemory } from '../../aiRuntime/perf/rendererMemoryTelemetry';
import {
  getYunaWindowIdByWebContentsId,
  getYunaWindowSurfaceById,
} from './yunaAppWindow';
import { isYunaQuitInProgress } from './yunaQuitState';

/** 崩溃时窗口摘要（供核心逻辑与依赖注入使用） */
export interface RendererCrashTarget {
  /** 窗口身份（yunaWinId；未登记窗口为 wc-<webContentsId>） */
  winId: string;
  /** 窗口 surface（agent/editor 等；未知为空串） */
  surface: string;
  /** webContents id */
  webContentsId: number;
  /** 崩溃原因（Electron RenderProcessGoneDetails.reason） */
  reason: string;
  /** 退出码 */
  exitCode: number;
  /** 崩溃时页面 URL（截断） */
  url: string;
  /** 窗口标题 */
  windowTitle: string;
}

/** 提示框选项（Electron MessageBoxOptions 的最小子集） */
export interface RendererCrashDialogOptions {
  /** 图标类型 */
  type: 'warning' | 'info';
  /** 标题 */
  title: string;
  /** 主文案 */
  message: string;
  /** 说明文案 */
  detail: string;
  /** 按钮文案 */
  buttons: string[];
  /** 默认按钮下标 */
  defaultId: number;
  /** 取消按钮下标（Esc） */
  cancelId: number;
}

/** 崩溃恢复核心依赖（注入以便单测） */
export interface RendererCrashRecoveryDeps {
  /** 时间源（缺省 Date.now） */
  now?: () => number;
  /** 重新加载指定窗口的渲染进程 */
  reload: (target: RendererCrashTarget) => void;
  /** 关闭指定窗口 */
  closeWindow: (target: RendererCrashTarget) => void;
  /** 弹窗（返回按钮下标；无窗口可挂时也应能降级显示） */
  showMessageBox: (target: RendererCrashTarget, options: RendererCrashDialogOptions) => Promise<number>;
  /** 结构化日志出口 */
  log: (line: string) => void;
  /** 读取窗口最近内存样本 */
  readRecentMemory?: (winId: string) => readonly RendererMemorySample[];
  /** 是否处于应用退出流程 */
  isQuitting?: () => boolean;
  /** 延迟执行（缺省 setTimeout） */
  schedule?: (fn: () => void, delayMs: number) => void;
}

/** 崩溃恢复操作结果 */
export interface RendererCrashRecoveryResult {
  /** 采取的动作 */
  action: 'auto-reload' | 'prompt' | 'none';
  /** 本时间窗内第几次崩溃 */
  attempts: number;
}

/** 崩溃恢复控制器 */
export interface RendererCrashRecovery {
  /** 处理一次渲染进程崩溃事件 */
  handleCrash: (target: RendererCrashTarget) => RendererCrashRecoveryResult;
  /** 清空全部/指定窗口的崩溃计数（测试与正常重载后复用） */
  reset: (winId?: string) => void;
}

/** 自动重载前延迟（毫秒）：等 Electron 完成崩溃清理） */
export const CRASH_AUTO_RELOAD_DELAY_MS = 800;

/** 同一窗口连续崩溃计数窗口（毫秒） */
export const CRASH_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

/** 时间窗内允许自动重载的最大次数（超过则改为弹窗让用户选择） */
export const CRASH_MAX_AUTO_RELOADS = 2;

/** 每个窗口最多保留的崩溃时间戳条数（有界） */
const CRASH_ATTEMPT_MAX_STORED = 16;

/** 崩溃原因 → 中文展示文案 */
export function crashReasonLabel(reason: string): string {
  switch (reason) {
    case 'oom':
      return '内存不足（OOM）';
    case 'crashed':
      return '渲染进程崩溃';
    case 'killed':
      return '渲染进程被终止';
    case 'abnormal-exit':
      return '异常退出';
    case 'launch-failed':
      return '启动失败';
    case 'integrity-failure':
      return '完整性校验失败';
    case 'memory-eviction':
      return '内存回收';
    case 'clean-exit':
      return '正常退出';
    default:
      return reason || '未知原因';
  }
}

/** 窗口展示名（surface 优先，其次标题） */
function windowDisplayName(target: RendererCrashTarget): string {
  if (target.surface === 'agent') return 'Agent 窗口';
  if (target.surface === 'editor') return 'Editor 窗口';
  if (target.windowTitle) return `窗口「${target.windowTitle.slice(0, 40)}」`;
  return `窗口 ${target.winId.slice(0, 8)}`;
}

/**
 * 构造崩溃恢复控制器（依赖注入）。
 * @param deps 注入依赖
 * @returns 控制器
 */
export function createRendererCrashRecovery(deps: RendererCrashRecoveryDeps): RendererCrashRecovery {
  /** 各窗口最近的崩溃时间戳（毫秒；按 windowId 聚合） */
  const attemptsByWin = new Map<string, number[]>();

  /** 记录并截断某窗口本时间窗内的时间戳 */
  const pushAttempt = (winId: string, now: number): number[] => {
    const recent = (attemptsByWin.get(winId) ?? []).filter(
      (at) => now - at <= CRASH_ATTEMPT_WINDOW_MS,
    );
    recent.push(now);
    const bounded = recent.slice(-CRASH_ATTEMPT_MAX_STORED);
    // info 重插 Map 保持窗口顺序有界（过多窗口时淘汰最旧条目）
    attemptsByWin.delete(winId);
    attemptsByWin.set(winId, bounded);
    while (attemptsByWin.size > 64) {
      const oldest = attemptsByWin.keys().next().value;
      if (oldest === undefined) break;
      attemptsByWin.delete(oldest);
    }
    return bounded;
  };

  /** 组装崩溃日志行（含窗口身份与最近内存样本压缩摘要） */
  const buildCrashLogLine = (
    target: RendererCrashTarget,
    attempts: number,
    action: string,
  ): string => {
    const samples = deps.readRecentMemory?.(target.winId) ?? [];
    const memoryTail = samples.slice(-3).map((sample) => ({
      t: sample.sampledAt,
      heapMB: Math.round(sample.heapUsedBytes / 1_048_576),
      nodes: sample.domNodes,
      vis: sample.visibility,
    }));
    return (
      `[RENDERER_CRASH] action=${action} attempts=${attempts} win=${target.winId} ` +
      `surface=${target.surface || '-'} wc=${target.webContentsId} reason=${target.reason} ` +
      `exitCode=${target.exitCode} title=${JSON.stringify(target.windowTitle.slice(0, 80))} ` +
      `url=${JSON.stringify(target.url.slice(0, 200))} ` +
      `recentMemory=${JSON.stringify(memoryTail)}`
    );
  };

  return {
    handleCrash(target: RendererCrashTarget): RendererCrashRecoveryResult {
      /** 当前时间（毫秒） */
      const now = deps.now ? deps.now() : Date.now();
      /** 退出中或正常退出：不重载，仅落日志 */
      if (deps.isQuitting?.() === true || target.reason === 'clean-exit') {
        const attempts = (attemptsByWin.get(target.winId) ?? []).length;
        deps.log(buildCrashLogLine(target, attempts, 'skip'));
        return { action: 'none', attempts };
      }
      /** 本时间窗内崩溃时间戳（含本次） */
      const attempts = pushAttempt(target.winId, now);
      /** 本次为第几次崩溃 */
      const count = attempts.length;
      /** 窗口展示名 */
      const name = windowDisplayName(target);
      /** 原因文案 */
      const reasonText = crashReasonLabel(target.reason);
      /** 短原因（详情行使用） */
      const shortReason = `${reasonText}（${target.reason}，exitCode=${target.exitCode}）`;

      if (count <= CRASH_MAX_AUTO_RELOADS) {
        // info 自动重载 + 信息提示：窗口很快恢复；提示告知用户刚才发生了什么
        deps.log(buildCrashLogLine(target, count, 'auto-reload'));
        void Promise.resolve(
          deps.showMessageBox(target, {
            type: 'warning',
            title: '窗口已自动恢复',
            message: `${name}的渲染进程意外退出，已自动重新加载。`,
            detail: `原因：${shortReason}\n\n如果该窗口中的未保存内容丢失，请检查对应文件。`,
            buttons: ['知道了'],
            defaultId: 0,
            cancelId: 0,
          }),
        ).catch(() => undefined);
        const schedule = deps.schedule ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
        schedule(() => deps.reload(target), CRASH_AUTO_RELOAD_DELAY_MS);
        return { action: 'auto-reload', attempts: count };
      }

      // info 时间窗内反复崩溃：停止自动重载，让用户决定是否重载（防止 OOM 重载循环）
      deps.log(buildCrashLogLine(target, count, 'prompt'));
      void Promise.resolve(
        deps.showMessageBox(target, {
          type: 'warning',
          title: '窗口渲染进程反复崩溃',
          message: `${name}的渲染进程在 ${Math.round(CRASH_ATTEMPT_WINDOW_MS / 60000)} 分钟内已崩溃 ${count} 次。`,
          detail:
            `最近一次原因：${shortReason}\n\n` +
            '自动重载已暂停，避免反复崩溃。可手动重新加载窗口；若仍崩溃，请检查系统内存占用或提供日志以协助排查。',
          buttons: ['重新加载窗口', '关闭窗口'],
          defaultId: 0,
          cancelId: 0,
        }),
      )
        .then((response) => {
          if (response === 1) {
            deps.closeWindow(target);
            return;
          }
          // info 用户主动重新加载：重置计数后再重载，给一次新的自愈机会
          attemptsByWin.delete(target.winId);
          deps.reload(target);
        })
        .catch(() => undefined);
      return { action: 'prompt', attempts: count };
    },

    reset(winId?: string): void {
      if (winId === undefined) {
        attemptsByWin.clear();
      } else {
        attemptsByWin.delete(winId);
      }
    },
  };
}

/** 按 webContents id 查找存活窗口 */
function findWindowByWebContentsId(webContentsId: number): BrowserWindow | null {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && win.webContents && win.webContents.id === webContentsId) {
      return win;
    }
  }
  return null;
}

/** 注册统一入口（幂等）：监听 app 'render-process-gone' 并接线 Electron 依赖 */
export function registerRendererCrashRecovery(): void {
  if (registered) {
    return;
  }
  registered = true;
  // info 应用真正退出阶段（will-quit 后）不触发任何重载/弹窗
  let appWillQuit = false;
  app.on('will-quit', () => {
    appWillQuit = true;
  });
  const recovery = createRendererCrashRecovery({
    reload: (target) => {
      const win = findWindowByWebContentsId(target.webContentsId);
      if (!win || win.isDestroyed()) return;
      try {
        win.webContents.reload();
      } catch (err) {
        errorLogger.error(`[RENDERER_CRASH] reload-failed win=${target.winId}`, err);
      }
    },
    closeWindow: (target) => {
      const win = findWindowByWebContentsId(target.webContentsId);
      if (win && !win.isDestroyed()) {
        win.close();
      }
    },
    showMessageBox: (target, options) => {
      const win = findWindowByWebContentsId(target.webContentsId);
      const electronOptions = options as unknown as Electron.MessageBoxOptions;
      const promise = win && !win.isDestroyed()
        ? dialog.showMessageBox(win, electronOptions)
        : dialog.showMessageBox(electronOptions);
      return promise.then((result) => result.response).catch(() => 0);
    },
    log: (line) => errorLogger.error(line),
    readRecentMemory: readRecentRendererMemory,
    isQuitting: () => appWillQuit || isYunaQuitInProgress(),
  });
  app.on('render-process-gone', (_event, webContents, details) => {
    try {
      // info 窗口已销毁/正在关闭（正常关窗、退出流程）：只落日志，不重载不弹窗
      const liveWindow = BrowserWindow.fromWebContents(webContents);
      if (!liveWindow || liveWindow.isDestroyed()) {
        errorLogger.error(
          `[RENDERER_CRASH] action=skip reason=window-destroyed wc=${webContents.id} crashReason=${String(details?.reason ?? '')} exitCode=${String(details?.exitCode ?? '')}`,
        );
        return;
      }
      /** 窗口身份（未登记时退化为 wc-<id>） */
      const yunaWinId = getYunaWindowIdByWebContentsId(webContents.id);
      /** 崩溃时 URL（尽量取；失败给空串） */
      let url = '';
      try {
        url = webContents.getURL() ?? '';
      } catch {
        url = '';
      }
      /** 窗口标题（失败给空串） */
      let windowTitle = '';
      try {
        windowTitle = liveWindow.getTitle();
      } catch {
        windowTitle = '';
      }
      recovery.handleCrash({
        winId: yunaWinId ?? `wc-${webContents.id}`,
        surface: yunaWinId ? getYunaWindowSurfaceById(yunaWinId) ?? '' : '',
        webContentsId: webContents.id,
        reason: String(details?.reason ?? ''),
        exitCode: typeof details?.exitCode === 'number' ? details.exitCode : 0,
        url,
        windowTitle,
      });
    } catch (err) {
      // info 崩溃处理自身异常不得再抛（避免骚扰主进程事件循环）
      errorLogger.error('[RENDERER_CRASH] handle-failed', err);
    }
  });
}

/** 注册幂等标记 */
let registered = false;
