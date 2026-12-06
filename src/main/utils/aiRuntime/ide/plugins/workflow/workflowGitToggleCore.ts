/**
 * workflowGitToggleCore — 工作流初始化产物的 git 保存开关（纯核心，无 IO）。
 *
 * 三态决策（承接设计 D9）：
 *   - `stage`：把工作流产物加入 git 暂存（工作区共享配置）
 *   - `exclude`：写入 `.git/info/exclude`（本机生效、不进版本库）
 *   - `none`：不做任何 git 操作
 *
 * 约束：非 git 仓库时任何档位都退化为 `none`（无可操作对象）。
 */

/** git 保存档位 */
export type WorkflowGitToggleMode = 'stage' | 'exclude' | 'none';

/** 决策入参 */
export interface WorkflowGitToggleInput {
  /** 用户选择的档位 */
  mode: WorkflowGitToggleMode;
  /** 工作区是否为 git 仓库 */
  isGitRepository: boolean;
  /** 待处理路径（工作区相对路径） */
  paths: readonly string[];
}

/** 决策结果 */
export interface WorkflowGitTogglePlan {
  /** 实际生效档位（非 git 仓库降级为 none） */
  effectiveMode: WorkflowGitToggleMode;
  /** 是否发生了降级 */
  downgraded: boolean;
  /** stage 档位下要暂存的路径 */
  stagePaths: string[];
  /** exclude 档位下要写入排除文件的路径 */
  excludePaths: string[];
  /** 说明（展示给用户） */
  detail: string;
}

/**
 * 归一待处理路径（去空白、去重、转正斜杠、剔除空项）
 *
 * @param paths 原始路径
 * @returns 归一后的路径
 */
function normalizePaths(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of paths) {
    const normalized = typeof raw === 'string' ? raw.trim().replace(/\\/g, '/') : '';
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * 计算 git 保存计划
 *
 * @param input 决策入参
 * @returns 计划
 */
export function planWorkflowGitToggle(input: WorkflowGitToggleInput): WorkflowGitTogglePlan {
  const paths = normalizePaths(input.paths);
  if (input.mode === 'none') {
    return {
      effectiveMode: 'none',
      downgraded: false,
      stagePaths: [],
      excludePaths: [],
      detail: '未选择 git 保存方式，初始化产物仅保留在本地工作区。',
    };
  }
  if (!input.isGitRepository) {
    return {
      effectiveMode: 'none',
      downgraded: true,
      stagePaths: [],
      excludePaths: [],
      detail: '当前工作区不是 git 仓库，已跳过 git 保存操作。',
    };
  }
  if (paths.length === 0) {
    return {
      effectiveMode: 'none',
      downgraded: true,
      stagePaths: [],
      excludePaths: [],
      detail: '没有需要处理的初始化产物路径。',
    };
  }
  if (input.mode === 'stage') {
    return {
      effectiveMode: 'stage',
      downgraded: false,
      stagePaths: paths,
      excludePaths: [],
      detail: `将 ${paths.length} 项初始化产物加入 git 暂存。`,
    };
  }
  return {
    effectiveMode: 'exclude',
    downgraded: false,
    stagePaths: [],
    excludePaths: paths,
    detail: `将 ${paths.length} 项初始化产物写入本机排除文件（不进版本库）。`,
  };
}

/**
 * 生成 `.git/info/exclude` 的追加内容（已存在的行不重复）
 *
 * @param paths 要排除的路径
 * @param existingContent 现有文件内容
 * @returns 需要追加的文本（null 表示无需追加）
 */
export function buildGitExcludeAppend(
  paths: readonly string[],
  existingContent: string,
): string | null {
  const existingLines = new Set(
    existingContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  );
  const missing = normalizePaths(paths).filter((item) => !existingLines.has(item));
  if (missing.length === 0) {
    return null;
  }
  const needsLeadingNewline =
    existingContent.length > 0 && !existingContent.endsWith('\n');
  return `${needsLeadingNewline ? '\n' : ''}${missing.join('\n')}\n`;
}
