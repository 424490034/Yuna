/**
 * gitParseWorkerProtocol — Git 状态解析 worker 的主线程/线程协议（结构与消息类型）。
 *
 * 把 `git status -z` 的纯文本解析搬到独立线程，避免大仓库 10k 条目解析占用主线程；
 * 入口产物与主进程同目录（见 vite 配置），入口缺失或线程失败时由客户端回退同进程解析。
 */

import type { GitStatusAggregateResult } from './gitStatusZCore';

/** worker 入口产物文件名（与主进程 bundle 同目录） */
export const GIT_PARSE_WORKER_ENTRY_FILE = 'gitParseWorkerEntry.js';

/** worker 启动数据：原始 status 文本 + 路径映射视角 */
export interface GitParseWorkerData {
  /** `git status --branch -z` 原始输出 */
  stdout: string;
  /** 工作区根（可能是仓库子目录） */
  root: string;
  /** 仓库顶层目录 */
  topLevel: string;
}

/** worker 回传消息 */
export type GitParseWorkerMessage =
  | { ok: true; result: GitStatusAggregateResult }
  | { ok: false; error: string };
