/**
 * scheduledPromptConstants — 通用定时提示共享常量
 */

/** 定时提示虚拟窗口 id（无需真实 BrowserWindow） */
export const SCHEDULED_PROMPT_WIN_ID = 'scheduled-prompt-win';

/** 定时提示沙箱目录名 */
export const SCHEDULED_PROMPT_SANDBOX_DIR = 'yuna-scheduled-prompt-workspaces';

/** 定时提示线程标题 */
export const SCHEDULED_PROMPT_THREAD_TITLE = '定时提示';

/** 忙时固定退避毫秒 */
export const SCHEDULED_PROMPT_BUSY_RETRY_MS = 2_000;

/** 提示词正文最大字符数 */
export const SCHEDULED_PROMPT_TEXT_MAX = 4_000;
