// info eval 改动与 git diff 改动的合并语义：并集为提交候选，来源分离用于提示与审批
import * as path from 'node:path';

// info 合并输入
export interface EvalTouchMergeInput {
  // info 仓库当前 diff 得到的相对路径
  gitChangedPaths: readonly string[];
  // info eval 执行期间被改的相对路径（采集自写入日志）
  evalTouchedPaths: readonly string[];
}

// info 合并结果
export interface EvalTouchMergeResult {
  // info 并集（提交候选，已排序）
  paths: string[];
  // info eval 触及且存在净改动
  both: string[];
  // info 仅 git diff 可见（非 eval 写入）
  gitOnly: string[];
  // info 仅 eval 触及但无净改动（已回滚或已提交，需人工复核）
  evalOnly: string[];
}

// info 归一化为 posix 相对路径
function normalize(relative: string): string {
  return path.posix.normalize(relative.split(path.sep).join('/'));
}

// info 去重归一
function unique(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of input) {
    const normalized = normalize(item.trim());
    if (
      normalized.length === 0 ||
      normalized === '.' ||
      normalized.startsWith('..') ||
      path.posix.isAbsolute(normalized) ||
      /^[a-zA-Z]:/.test(normalized)
    ) {
      continue;
    }
    if (seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    result.push(normalized);
  }
  return result;
}

/**
 * 合并两类改动来源：并集即选择性提交候选；eval 改动落在 git diff 之外说明已无净改动。
 * @param input git diff 路径与 eval 触及路径
 * @returns 并集与来源分类
 */
export function mergeEvalAndGitChanges(input: EvalTouchMergeInput): EvalTouchMergeResult {
  const git = unique(input.gitChangedPaths);
  const evalTouched = unique(input.evalTouchedPaths);
  const gitSet = new Set(git);
  const evalSet = new Set(evalTouched);
  const paths = [...new Set([...git, ...evalTouched])].sort((left, right) => left.localeCompare(right));
  const both = git.filter((item) => evalSet.has(item)).sort((left, right) => left.localeCompare(right));
  const gitOnly = git.filter((item) => !evalSet.has(item)).sort((left, right) => left.localeCompare(right));
  const evalOnly = evalTouched.filter((item) => !gitSet.has(item)).sort((left, right) => left.localeCompare(right));
  return { paths, both, gitOnly, evalOnly };
}
