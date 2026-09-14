/**
 * Git 状态快照注入 — 为 Agent 对话提供当前分支、未提交改动和最近提交的上下文。
 *
 * 使用 memoize 缓存，避免每轮都重复 exec。
 * 缓存有效期 30 秒，适合交互式对话节奏。
 */

import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { aiLogger } from '../../../logger';

const execFileAsync = promisify(execFile);

/** 快照缓存有效期（ms） */
const GIT_CACHE_TTL_MS = 30_000;
/** status 文本截断上限（防止超大仓库污染 system prompt） */
const GIT_STATUS_MAX_CHARS = 2_000;
/** 最近提交条数 */
const GIT_LOG_LINES = 5;

type GitCache = {
  rootNorm: string;
  block: string;
  ts: number;
};

/** 工作区根 → 快照缓存 */
const cacheByRoot = new Map<string, GitCache>();

/**
 * 在指定 cwd 执行 git 命令
 * @returns null = 命令失败（非 git 仓库/权限/超时）；空串 = 命令成功且无输出——两者语义不同不可混淆
 */
async function runGit(args: string[], cwd: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd,
      windowsHide: true,
      timeout: 5_000,
      maxBuffer: 512 * 1024,
      encoding: 'utf8',
    });
    return stdout.trim();
  } catch (err) {
    // info 失败留痕：status 失败被当 clean 会误导模型跳过 diff 检查/提交（错误吞掉防护）
    aiLogger.warn(
      `[gitContext] git ${args[0]} failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

/**
 * 返回 Markdown 格式的 git 上下文块。
 * 若 cwd 不是 git 仓库，或 git 不可用，返回空串。
 * 结果缓存 30 秒，同一 root 下多次调用直接返回缓存值。
 */
export async function getGitContextBlock(root: string): Promise<string> {
  const rootNorm = path.normalize(path.resolve(root));
  const now = Date.now();
  const cache = cacheByRoot.get(rootNorm);
  if (cache && now - cache.ts < GIT_CACHE_TTL_MS) {
    return cache.block;
  }

  const [branchRes, statusRes, logRes] = await Promise.all([
    runGit(['branch', '--show-current'], root),
    runGit(['status', '--short'], root),
    runGit(['log', '--oneline', `-${GIT_LOG_LINES}`], root),
  ]);
  const branch = branchRes ?? '';
  const statusRaw = statusRes ?? '';
  const logRaw = logRes ?? '';
  // info 非仓库判定：三者皆空（status 失败 null 不参与空串判定，避免 status 失败误判非仓库）
  if (!branch && !statusRaw && !logRaw && statusRes === '') {
    // 不是 git 仓库或 git 不可用
    cacheByRoot.set(rootNorm, { rootNorm, block: '', ts: now });
    return '';
  }

  const status =
    statusRaw.length > GIT_STATUS_MAX_CHARS
      ? statusRaw.slice(0, GIT_STATUS_MAX_CHARS) + '\n... (truncated)'
      : statusRaw;

  const parts: string[] = ['## Git context (snapshot)'];
  if (branch) parts.push(`**Branch:** ${branch}`);
  // info status 失败显式声明不可用：失败与 clean 语义不同（失败时模型不可假设无未提交改动）
  if (statusRes === null) {
    parts.push('**Status:** unavailable (git command failed — do NOT assume clean)');
  } else if (status) {
    parts.push(`**Status:**\n\`\`\`\n${status}\n\`\`\``);
  } else {
    parts.push('**Status:** clean (no uncommitted changes)');
  }
  if (logRaw) {
    parts.push(`**Recent commits:**\n\`\`\`\n${logRaw}\n\`\`\``);
  }

  const block = parts.join('\n\n');
  cacheByRoot.set(rootNorm, { rootNorm, block, ts: now });
  return block;
}

/** 清除某工作区根的缓存（该窗关闭文件夹时调用，避免误清其它窗）。 */
export function clearGitContextCacheForRoot(root: string): void {
  cacheByRoot.delete(path.normalize(path.resolve(root)));
}
