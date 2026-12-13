// info eval 写入追踪环境：把钩子目录注入子进程环境，经统一日志收集被改文件
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';

import { EVAL_TOUCH_HOOK_FILES } from './evalTouchHookSource';

// info 日志文件环境变量（钩子据此追加被改路径）
export const EVAL_TOUCH_LOG_ENV = 'YUNA_TOUCH_LOG';
// info 同步标记：eval 单元格中途可多次刷新，重复写入也上报
export const EVAL_TOUCH_SYNC_ENV = 'YUNA_TOUCH_SYNC';
// info Node/Bun 预载文件名
export const EVAL_TOUCH_PRELOAD = '_yuna_preload.cjs';

// info Python 内核侧注入的追踪参数
export interface EvalTouchKernelOptions {
  // info 已落盘的钩子目录
  hookDir: string;
  // info 本次会话的写入日志文件
  logFile: string;
}

// info 钩子目录的稳定内容哈希
function hookHash(): string {
  return createHash('sha256').update(JSON.stringify(EVAL_TOUCH_HOOK_FILES)).digest('hex').slice(0, 12);
}

// info 落盘钩子文件（按内容哈希分目录；已存在则复用，写入后改名避免半文件）
export function stageEvalTouchHook(baseDir: string): string {
  const dir = path.join(baseDir, 'touch-hook', hookHash());
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const [name, content] of Object.entries(EVAL_TOUCH_HOOK_FILES)) {
    const target = path.join(dir, name);
    if (fs.existsSync(target)) {
      continue;
    }
    const staging = `${target}.${process.pid}.${Date.now().toString(36)}.tmp`;
    fs.writeFileSync(staging, content, { mode: 0o600 });
    try {
      fs.renameSync(staging, target);
    } catch {
      // info 并发写入时目标已就绪，清理临时文件即可
      try {
        fs.rmSync(staging, { force: true });
      } catch {
        // info 临时文件清理失败可忽略
      }
    }
  }
  return dir;
}

// info 去重并前置钩子目录到 PYTHONPATH
function mergePythonPath(current: string | undefined, hookDir: string): string {
  const entries = [hookDir, ...(current ? current.split(path.delimiter) : [])];
  const unique = entries.filter((entry, index) => entry.length > 0 && entries.indexOf(entry) === index);
  return unique.join(path.delimiter);
}

// info 把预载追加到 Node 选项（已存在则原样保留）
function mergeNodeOptions(current: string | undefined, preload: string): string {
  const existing = current ? current.trim() : '';
  if (existing.includes(JSON.stringify(preload)) || existing.includes(preload)) {
    return existing;
  }
  const flag = `--require ${JSON.stringify(preload)}`;
  return existing ? `${existing} ${flag}` : flag;
}

// info 把预载追加到 Bun 选项（路径含空白时不注入，Bun 无法引用）
function mergeBunOptions(current: string | undefined, preload: string): string | undefined {
  const words = current ? current.split(/\s+/).filter((word) => word.length > 0) : [];
  if (words.some((word) => word === `--preload=${preload}`)) {
    return current;
  }
  const next = [...words, `--preload=${preload}`];
  return next.join(' ');
}

// info 组装追踪环境：Python/Node/Bun 预载 + 日志文件 + 同步标记
export function buildEvalTouchEnv(
  hookDir: string,
  logFile: string,
  env: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const preload = path.join(hookDir, EVAL_TOUCH_PRELOAD);
  const next: NodeJS.ProcessEnv = {
    ...env,
    PYTHONPATH: mergePythonPath(env.PYTHONPATH, hookDir),
    NODE_OPTIONS: mergeNodeOptions(env.NODE_OPTIONS, preload),
    [EVAL_TOUCH_LOG_ENV]: logFile,
    [EVAL_TOUCH_SYNC_ENV]: '1',
  };
  // info Bun 选项路径含空白时无法引用，跳过注入
  if (!/\s/.test(preload)) {
    next.BUN_OPTIONS = mergeBunOptions(env.BUN_OPTIONS, preload);
  }
  return next;
}

// info 建立钩子目录与日志文件（默认目录由调用方给出，失败抛出由调用方兜底）
export function prepareEvalTouch(
  baseDir: string,
  logFile: string,
): EvalTouchKernelOptions {
  const hookDir = stageEvalTouchHook(baseDir);
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  return { hookDir, logFile };
}
