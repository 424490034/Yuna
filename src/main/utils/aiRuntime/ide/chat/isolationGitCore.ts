/**
 * 隔离执行（git 工作树 + 变更回灌）
 *
 * 口径：
 * - 仅对 git 仓库生效：先解析仓库根，再在隔离目录创建独立工作树；
 * - 隔离任务结束后，把隔离工作树的变更生成为补丁并回灌主工作区；
 * - 回灌冲突不静默吞掉：返回冲突文件清单与摘要文本，由调用方决定后续处理。
 */

/** git 命令执行结果 */
export interface GitExecResult {
  /** 退出码 */
  code: number;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
}

/** git 命令执行器（测试可注入替身） */
export type GitExec = (args: string[], cwd: string) => Promise<GitExecResult>;

/** 隔离上下文 */
export interface IsolationGitContext {
  /** 主工作区（git 仓库根） */
  mainRoot: string;
  /** 隔离工作树路径 */
  isolationPath: string;
  /** 隔离分支名 */
  branch: string;
}

/** 回灌结论 */
export interface IsolationMergeOutcome {
  /** 是否成功回灌 */
  merged: boolean;
  /** 应用的补丁文件数 */
  appliedFiles: number;
  /** 冲突文件 */
  conflicts: string[];
  /** 说明 */
  message: string;
}

/**
 * 解析 git 仓库根
 *
 * @param exec 执行器
 * @param cwd 起始目录
 * @returns 仓库根；非 git 仓库返回 null
 */
export async function resolveGitRoot(exec: GitExec, cwd: string): Promise<string | null> {
  const result = await exec(['rev-parse', '--show-toplevel'], cwd);
  if (result.code !== 0) {
    return null;
  }
  const root = result.stdout.trim();
  return root.length > 0 ? root : null;
}

/**
 * 创建隔离工作树
 *
 * @param exec 执行器
 * @param input 仓库根 / 隔离路径 / 分支名
 * @returns 是否创建成功与说明
 */
export async function createIsolationWorktree(
  exec: GitExec,
  input: { mainRoot: string; isolationPath: string; branch: string },
): Promise<{ ok: boolean; message: string }> {
  const result = await exec(
    ['worktree', 'add', '-b', input.branch, input.isolationPath],
    input.mainRoot,
  );
  if (result.code === 0) {
    return { ok: true, message: `已创建隔离工作树 ${input.isolationPath}` };
  }
  // info 分支已存在时改为检出既有分支（幂等重入）
  const retry = await exec(['worktree', 'add', input.isolationPath, input.branch], input.mainRoot);
  return retry.code === 0
    ? { ok: true, message: `已复用隔离工作树 ${input.isolationPath}` }
    : { ok: false, message: retry.stderr.trim() || '隔离工作树创建失败' };
}

/** 从 git 输出中提取冲突文件 */
function parseConflicts(stderr: string): string[] {
  const conflicts: string[] = [];
  for (const line of stderr.split('\n')) {
    const match = line.match(/error: (.+?): (?:patch failed|does not apply)/i);
    if (match?.[1]) {
      conflicts.push(match[1]);
    }
  }
  return [...new Set(conflicts)];
}

/** 解析补丁涉及的文件数 */
function countPatchFiles(patch: string): number {
  const matches = patch.match(/^diff --git /gm);
  return matches ? matches.length : 0;
}

/**
 * 把隔离工作树的变更回灌主工作区
 *
 * @param exec 执行器
 * @param input 隔离路径 / 主仓库根
 * @returns 回灌结论
 */
export async function mergeIsolatedChanges(
  exec: GitExec,
  input: { isolationPath: string; mainRoot: string },
): Promise<IsolationMergeOutcome> {
  const diff = await exec(['diff', 'HEAD', '--binary'], input.isolationPath);
  if (diff.code !== 0) {
    return {
      merged: false,
      appliedFiles: 0,
      conflicts: [],
      message: diff.stderr.trim() || '读取隔离变更失败',
    };
  }
  if (!diff.stdout.trim()) {
    return { merged: true, appliedFiles: 0, conflicts: [], message: '隔离工作树无变更' };
  }
  const patchFiles = countPatchFiles(diff.stdout);
  const apply = await exec(['apply', '--3way', '--whitespace=nowarn', '-'], input.mainRoot);
  if (apply.code === 0) {
    return {
      merged: true,
      appliedFiles: patchFiles,
      conflicts: [],
      message: `已回灌 ${patchFiles} 个文件的变更`,
    };
  }
  const conflicts = parseConflicts(apply.stderr);
  return {
    merged: false,
    appliedFiles: 0,
    conflicts,
    message: conflicts.length > 0
      ? `回灌冲突：${conflicts.join(', ')}`
      : apply.stderr.trim() || '补丁应用失败',
  };
}

/**
 * 渲染隔离执行摘要
 *
 * @param input 摘要输入
 * @returns 摘要文本
 */
export function renderIsolationSummary(input: {
  isolationPath: string;
  outcome: IsolationMergeOutcome;
}): string {
  return [
    `隔离工作树：${input.isolationPath}`,
    `回灌结果：${input.outcome.merged ? '成功' : '失败'}`,
    `变更文件数：${input.outcome.appliedFiles}`,
    ...(input.outcome.conflicts.length > 0 ? [`冲突文件：${input.outcome.conflicts.join(', ')}`] : []),
    `说明：${input.outcome.message}`,
  ].join('\n');
}
