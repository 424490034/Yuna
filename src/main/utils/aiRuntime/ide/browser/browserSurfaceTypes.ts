// info 内嵌浏览器主进程动作的公共类型（browser_control 的下载/PDF/Cookie/Storage/Frame 扩展）

import type { WebContents } from 'electron';

/** 动作执行目标（内置浏览器 webview 或 Edge 原生视图） */
export interface BrowserSurfaceTarget {
  /** 页面 webContents */
  webContents: WebContents;
}

/** 主进程动作入参（字段与 browser_control schema 对应） */
export interface BrowserSurfaceActionInput {
  /** 动作名 */
  action: string;
  /** Cookie 查询 URL 或 storageState 关联 URL */
  url?: string;
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 下载 id */
  downloadId?: string;
  /** 待写入 Cookie */
  cookie?: unknown;
  /** 导出/导入文件路径（工作区相对或绝对） */
  filePath?: string;
  /** PDF 纸张规格 */
  paperFormat?: string;
  /** PDF 是否横向 */
  landscape?: boolean;
  /** PDF 是否打印背景 */
  printBackground?: boolean;
  /** 目标 frame id */
  frameId?: string;
  /** CSS 选择器 */
  selector?: string;
  /** 输入文本 */
  text?: string;
  /** 输入后回车 */
  pressEnter?: boolean;
}

/** 主进程动作结果 */
export type BrowserSurfaceActionResult =
  | { ok: true; result: unknown }
  | { ok: false; error: string };
