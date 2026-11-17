/**
 * reviewDiffCollectService — 审查 diff 采集（IO 层）。
 *
 * 支持工作区改动采集与 PR 基准提交 diff 采集；PR diff 按
 * 基准 SHA + 文件集合冻结代际，基准或文件集合变化时失效重建。
 */

import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { isSensitiveReviewPath, parseUnifiedDiff } from './reviewDiffCore';
import {
  computeReviewDiffGenerationKey,
  createInMemoryReviewDiffGenerationStore,
  normalizeReviewGenerationFiles,
  type ReviewDiffGenerationStore,
} from './reviewDiffGenerationCore';

const execFileAsync = promisify(execFile);

/** git 命令超时（毫秒） */
const GIT_TIMEOUT_MS = 15_000;

/** git 输出缓冲上限（字节） */
const GIT_MAX_BUFFER = 16 * 1024 * 1024;

/** 未跟踪文件读取上限（字节；超出视为二进制/过大跳过） */
const UNTRACKED_FILE_MAX_BYTES = 200_000;

/** 未跟踪文件数量上限 */
const UNTRACKED_FILE_MAX_COUNT = 50;

/** PR diff 冻结代际存储（进程内） */
const prDiffGenerationStore = createInMemoryReviewDiffGenerationStore();

/** git 命令执行结论 */
export interface GitCommandResult {
  /** 是否执行成功 */
  ok: boolean;
  /** 标准输出 */
  stdout: string;
  /** 是否因“不是 git 仓库”失败（视为无改动而非采集失败） */
  notRepo: boolean;
}

/** diff 采集依赖（测试可替换 git 执行、时钟与代次存储） */
export interface ReviewDiffCollectDeps {
  /** 执行 git 命令并区分“非仓库”与真实失败 */
  runGit: (root: string, args: string[]) => Promise<GitCommandResult>;
  /** 当前时刻（毫秒；作为冻结代次 fetchedAt） */
  now: () => number;
  /** PR diff 冻结代次存储 */
  store: ReviewDiffGenerationStore;
}

/** 工作区 diff 采集结果 */
export interface WorkspaceDiffResult {
  /** 合并后的 diff 文本 */
  diff: string;
  /** 是否采集失败（非“无改动”） */
  failed: boolean;
  /** PR diff 冻结代次时刻（毫秒；工作区改动采集缺省无代次） */
  fetchedAt?: number;
}

/** 执行 git 命令并区分“非仓库”与真实失败 */
async function runGit(root: string, args: string[]): Promise<GitCommandResult> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', root, ...args], {
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
    });
    return { ok: true, stdout, notRepo: false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, stdout: '', notRepo: /not a git repository/i.test(message) };
  }
}

/** 默认采集依赖：真实 git、系统时钟与进程内代次存储 */
const defaultReviewDiffCollectDeps: ReviewDiffCollectDeps = {
  runGit,
  now: () => Date.now(),
  store: prDiffGenerationStore,
};

/** 读取 git diff（语义为相对 HEAD 的全部改动） */
async function readGitDiff(
  root: string,
  deps: ReviewDiffCollectDeps,
): Promise<GitCommandResult> {
  return deps.runGit(root, ['diff', '--unified=3', 'HEAD']);
}

/** 列出未跟踪文件（相对路径） */
async function listUntrackedFiles(
  root: string,
  deps: ReviewDiffCollectDeps,
): Promise<GitCommandResult> {
  return deps.runGit(root, ['ls-files', '--others', '--exclude-standard']);
}

/** 把未跟踪文本文件合成为新文件 diff（二进制/超限返回空串） */
async function synthesizeUntrackedDiff(root: string, relativePath: string): Promise<string> {
  // info 敏感文件（密钥/凭据/环境变量）默认不上送审查模型
  if (isSensitiveReviewPath(relativePath)) {
    return '';
  }
  try {
    const buffer = await readFile(path.join(root, relativePath));
    if (buffer.length > UNTRACKED_FILE_MAX_BYTES || buffer.includes(0)) {
      return '';
    }
    const content = buffer.toString('utf8');
    const lines = content.split(/\r?\n/);
    return [
      `diff --git a/${relativePath} b/${relativePath}`,
      'new file mode 100644',
      '--- /dev/null',
      `+++ b/${relativePath}`,
      `@@ -0,0 +1,${lines.length} @@`,
      ...lines.map((line) => `+${line}`),
    ].join('\n');
  } catch {
    return '';
  }
}

/** 采集工作区完整 diff（已跟踪改动 + 未跟踪新文件；非 git 目录按无改动处理） */
export async function collectWorkspaceDiff(
  root: string,
  deps: ReviewDiffCollectDeps = defaultReviewDiffCollectDeps,
): Promise<WorkspaceDiffResult> {
  const tracked = await readGitDiff(root, deps);
  const untrackedResult = await listUntrackedFiles(root, deps);
  const failed = (!tracked.ok && !tracked.notRepo) || (!untrackedResult.ok && !untrackedResult.notRepo);
  if (failed) {
    return { diff: '', failed: true };
  }
  const untracked = untrackedResult.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, UNTRACKED_FILE_MAX_COUNT);
  if (untracked.length === 0) {
    return { diff: tracked.stdout, failed: false };
  }
  const synthesized = await Promise.all(untracked.map((relativePath) => synthesizeUntrackedDiff(root, relativePath)));
  return {
    diff: [tracked.stdout, ...synthesized.filter((item) => item.length > 0)]
      .filter((item) => item.length > 0)
      .join('\n'),
    failed: false,
  };
}

/** 把 `git diff --name-only` 输出拆为文件列表 */
function parseNameOnlyPaths(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, '/'))
    .filter((line) => line.length > 0);
}

/** 从完整 diff 解析全部变更文件（含被排除文件，保证代际文件集合完整） */
function collectDiffPaths(rawDiff: string): string[] {
  const snapshot = parseUnifiedDiff(rawDiff);
  return [...snapshot.files.map((file) => file.path), ...snapshot.excluded.map((file) => file.path)];
}

/** PR 代次键：基准 + 文件集合 + fetchedAt（多代次并存，旧快照仍可按 fetchedAt 钉住） */
function prDiffGenerationKey(
  baseSha: string,
  files: readonly string[],
  fetchedAt: number,
): string {
  return `${computeReviewDiffGenerationKey({ baseSha, files })}:${fetchedAt}`;
}

/** PR diff 采集输入 */
export interface PrDiffCollectInput {
  /** 临时 checkout 根目录 */
  root: string;
  /** 基准提交 SHA */
  baseSha: string;
  /** 钉住的代次时刻（毫秒；提供时只读该冻结快照，不抓取实时 diff） */
  fetchedAt?: number;
}

/**
 * 采集 PR diff：每次新审查抓取实时 diff 并写入 fetchedAt 代次；
 * 指定 fetchedAt 时只读该代次冻结快照，代次不存在显式失败。
 * @param input 采集输入
 * @param deps 采集依赖（缺省真实 git 与进程内代次存储）
 * @returns diff 采集结果
 */
export async function collectPrDiff(
  input: PrDiffCollectInput,
  deps: ReviewDiffCollectDeps = defaultReviewDiffCollectDeps,
): Promise<WorkspaceDiffResult> {
  const baseSha = input.baseSha.trim();
  if (!baseSha) {
    return { diff: '', failed: true };
  }
  const names = await deps.runGit(input.root, ['diff', '--name-only', baseSha, '--']);
  if (!names.ok) {
    return { diff: '', failed: true };
  }
  const files = parseNameOnlyPaths(names.stdout);
  // info 钉住代次：只读冻结快照，实时行刷新不得改变本次审查目标
  if (input.fetchedAt !== undefined) {
    const cached = deps.store.get(prDiffGenerationKey(baseSha, files, input.fetchedAt));
    if (cached) {
      return { diff: cached.rawDiff, failed: false, fetchedAt: cached.frozenAt };
    }
    return { diff: '', failed: true };
  }
  try {
    const full = await deps.runGit(input.root, ['diff', '--unified=3', baseSha, '--']);
    if (!full.ok) {
      throw new Error('review-pr-diff-failed');
    }
    // info 新审查取新快照：同基准同文件集合也重新抓取，旧 fetchedAt 代次仅供既有审查钉住
    const diffFiles = collectDiffPaths(full.stdout);
    const fetchedAt = deps.now();
    const key = prDiffGenerationKey(baseSha, diffFiles, fetchedAt);
    deps.store.set({
      key,
      baseSha,
      files: normalizeReviewGenerationFiles(diffFiles),
      frozenAt: fetchedAt,
      rawDiff: full.stdout,
    });
    return { diff: full.stdout, failed: false, fetchedAt };
  } catch {
    return { diff: '', failed: true };
  }
}
