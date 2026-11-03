/**
 * schedulerConstants — 调度器共享常量
 */

/** 调度窗口 id（虚拟窗口，无需真实 BrowserWindow） */
export const SCHEDULER_WIN_ID = 'scheduler-win';

/** 调度沙箱目录名 */
export const SCHEDULER_SANDBOX_DIR = 'yuna-scheduler-workspaces';

/** 心跳间隔 */
export const SCHEDULER_TICK_INTERVAL_MS = 30_000;

/** 日报线程标题 */
export const REPORT_THREAD_TITLE = '自主任务日报';

/** 补跑窗口上限（超过则仅标记错过，不再执行） */
export const CATCH_UP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
