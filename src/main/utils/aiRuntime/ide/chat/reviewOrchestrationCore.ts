/**
 * reviewOrchestrationCore — review 任务编排提示构建纯核心（无 IO）。
 *
 * 职责：把改动文件、排除项、diff 与多 agent 分组骨架拼装成审查编排提示；
 * 输出供主进程派发 reviewer 子任务，本核心不做任何读写或状态变更。
 */
/** 行数改动基础字段 */
export interface ReviewLineChange {
  path: string;
  linesAdded: number;
  linesRemoved: number;
}

/** 单个改动文件；ext 缺省由路径推导，hunksPreview 供跳过大 diff 时使用 */
export interface ReviewFileEntry extends ReviewLineChange {
  ext?: string;
  hunksPreview?: string;
}

/** 被排除的改动文件；reason 为排除原因 */
export interface ReviewExcludedEntry extends ReviewLineChange {
  reason: string;
}

/** 多 agent 分组骨架（不做实际派发） */
export interface ReviewAgentGroup {
  label: string;
  files: ReviewFileEntry[];
}

/** 主 review 编排输入 */
export interface ReviewOrchestrationInput {
  files: ReadonlyArray<ReviewFileEntry>;
  excluded?: ReadonlyArray<ReviewExcludedEntry>;
  agentCount: number;
  /** 是否启用 locality 多 agent 分组骨架 */
  multiAgent?: boolean;
  diffRaw?: string;
  /** 是否改为逐文件 diff 预览（大 diff 场景） */
  skipDiff?: boolean;
  /** 逐文件预览行数上限 */
  linesPerFile?: number;
  additionalInstructions?: string;
  modeLabel?: string;
  /** 覆盖派发工具指令首行（缺省沿用上游 task 工具口径；本仓用 TaskCreate） */
  distributionToolHint?: string;
  /** skipDiff 时的 diff 获取指令 */
  diffInstruction?: string;
  /** 上下文读取指令 */
  contextInstruction?: string;
}

/** 单文件 diff 预览默认行数上限 */
const DEFAULT_LINES_PER_FILE = 200;

/** 统计改动总量（负数按 0 计） */
export function sumReviewChanges(files: ReadonlyArray<ReviewFileEntry>): { totalAdded: number; totalRemoved: number } {
  let totalAdded = 0;
  let totalRemoved = 0;
  for (const file of files) {
    totalAdded += Math.max(0, Math.floor(file.linesAdded));
    totalRemoved += Math.max(0, Math.floor(file.linesRemoved));
  }
  return { totalAdded, totalRemoved };
}

/** 由路径推导文件扩展名（无扩展名回落 file） */
export function deriveFileExt(filePath: string): string {
  const base = filePath.replace(/\\/g, '/').split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) {
    return 'file';
  }
  return base.slice(dot + 1).toLowerCase();
}

/** 取文件所在目录键（根目录回落 .） */
function reviewDirKey(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const slash = normalized.lastIndexOf('/');
  return slash <= 0 ? '.' : normalized.slice(0, slash);
}

/** 渲染 changed-files Markdown 表（空列表给出占位文案） */
export function renderChangedFilesTable(files: ReadonlyArray<ReviewFileEntry>): string {
  if (files.length === 0) {
    return '_No files to review._';
  }
  const lines = ['| File | +/- | Type |', '| --- | --- | --- |'];
  for (const file of files) {
    const ext = file.ext ?? deriveFileExt(file.path);
    lines.push(`| ${file.path} | +${file.linesAdded}/-${file.linesRemoved} | ${ext} |`);
  }
  return lines.join('\n');
}

/** 渲染排除文件列表（空列表返回空串） */
export function renderExcludedFiles(excluded: ReadonlyArray<ReviewExcludedEntry>): string {
  if (excluded.length === 0) {
    return '';
  }
  return excluded.map((item) => `- \`${item.path}\` (+${item.linesAdded}/-${item.linesRemoved}) — ${item.reason}`).join('\n');
}

/** 构建分发指引（单 agent / 多 agent 与 locality 分组骨架） */
export function buildReviewDistributionGuidelines(input: {
  agentCount: number;
  multiAgent?: boolean;
  toolHint?: string;
}): string {
  const count = Math.max(1, Math.floor(input.agentCount));
  const lines = [input.toolHint?.trim() || 'Use the `task` tool with `agent: "reviewer"` and a `tasks` array.'];
  lines.push(count === 1 ? 'Create exactly **1 reviewer task**.' : `Spawn **${count} reviewer agents** in parallel.`);
  if (input.multiAgent === true) {
    lines.push(
      'Group files by locality, e.g.:',
      '- Same directory/module → same agent',
      '- Related functionality → same agent',
      '- Tests with their implementation files → same agent',
    );
  }
  return lines.join('\n');
}

/** 按目录聚合并均衡分配到各 agent，产出分组骨架（空输入返回空数组） */
export function planReviewAgentGroups(files: ReadonlyArray<ReviewFileEntry>, agentCount: number): ReviewAgentGroup[] {
  if (files.length === 0) {
    return [];
  }
  const byDir = new Map<string, ReviewFileEntry[]>();
  for (const file of files) {
    const dir = reviewDirKey(file.path);
    const bucket = byDir.get(dir);
    if (bucket) {
      bucket.push(file);
    } else {
      byDir.set(dir, [file]);
    }
  }
  // info 计算各目录改动权重，按权重降序、目录名升序稳定排序
  const dirGroups = Array.from(byDir.entries()).map(([dir, list]) => ({
    dir,
    list,
    weight: list.reduce((sum, file) => sum + file.linesAdded + file.linesRemoved, 0),
  }));
  dirGroups.sort((left, right) => right.weight - left.weight || (left.dir < right.dir ? -1 : left.dir > right.dir ? 1 : 0));
  const bucketCount = Math.min(Math.max(1, Math.floor(agentCount)), dirGroups.length);
  const groups: ReviewAgentGroup[] = Array.from({ length: bucketCount }, (_, index) => ({
    label: `agent-${index + 1}`,
    files: [],
  }));
  const loads = groups.map(() => 0);
  // info 贪心分配到当前负载最小的分组（负载相同按已收文件数稳定取舍）
  for (const group of dirGroups) {
    let target = 0;
    for (let index = 1; index < groups.length; index += 1) {
      const lighter = loads[index] < loads[target];
      const tieLessFilled = loads[index] === loads[target] && groups[index].files.length < groups[target].files.length;
      if (lighter || tieLessFilled) {
        target = index;
      }
    }
    groups[target].files.push(...group.list);
    loads[target] += group.weight;
  }
  return groups;
}

/** 截断 diff 预览到指定行数（超出追加省略标记） */
function limitPreviewLines(text: string, maxLines: number): string {
  const allLines = text.split('\n');
  if (allLines.length <= maxLines) {
    return text;
  }
  return `${allLines.slice(0, maxLines).join('\n')}\n... (truncated)`;
}

/** 渲染 Reviewer 必守指令段 */
function renderReviewerInstructions(input: { skipDiff: boolean; diffInstruction?: string; contextInstruction?: string }): string {
  const diffLine = input.skipDiff
    ? input.diffInstruction ?? 'Use the diff previews below (NEVER re-run git diff)'
    : 'MUST use diff hunks below (NEVER re-run git diff)';
  const contextLine = input.contextInstruction ?? 'Read only the context needed to evaluate the assigned files';
  return [
    'Reviewer MUST:',
    '1. Focus ONLY on assigned files',
    `2. ${diffLine}`,
    `3. ${contextLine}`,
    '4. Use incremental `yield` sections for findings and verdict fields; do NOT call a separate finding tool',
  ].join('\n');
}

/** 构建主 review 任务编排提示（changed-files 表 + diff 摘要 + 分组骨架） */
export function buildReviewOrchestrationPrompt(input: ReviewOrchestrationInput): string {
  const totals = sumReviewChanges(input.files);
  const agentCount = Math.max(1, Math.floor(input.agentCount));
  const multiAgent = input.multiAgent === true || agentCount > 1;
  const skipDiff = input.skipDiff === true;
  const linesPerFile = Math.max(1, Math.floor(input.linesPerFile ?? DEFAULT_LINES_PER_FILE));
  const modeLabel = input.modeLabel?.trim() || 'changed files';
  const parts: string[] = [
    '## Code Review Request', '', '### Mode', '', modeLabel, '',
    `### Changed Files (${input.files.length} files, +${totals.totalAdded}/-${totals.totalRemoved} lines)`,
    '', renderChangedFilesTable(input.files),
  ];
  const excluded = input.excluded ?? [];
  if (excluded.length > 0) {
    parts.push('', `### Excluded Files (${excluded.length})`, '', renderExcludedFiles(excluded));
  }
  parts.push(
    '', '### Distribution Guidelines', '', buildReviewDistributionGuidelines({ agentCount, multiAgent, toolHint: input.distributionToolHint }),
    '', '### Reviewer Instructions', '',
    renderReviewerInstructions({ skipDiff, diffInstruction: input.diffInstruction, contextInstruction: input.contextInstruction }),
  );
  if (skipDiff) {
    parts.push('', '### Diff Previews', '', `_Full diff too large (${input.files.length} files). Showing first ~${linesPerFile} lines per file._`);
    for (const file of input.files) {
      parts.push('', `#### ${file.path}`, '', '```diff', limitPreviewLines(file.hunksPreview ?? '', linesPerFile), '```');
    }
  } else {
    parts.push('', '### Diff', '', '<diff>', input.diffRaw ?? '', '</diff>');
  }
  const additional = input.additionalInstructions?.trim();
  if (additional) {
    parts.push('', '### Additional Instructions', '', additional);
  }
  return parts.join('\n');
}

/** 构建自定义指令 review 提示（单 reviewer，携带 custom instructions） */
export function buildCustomReviewPrompt(input: { instructions: string }): string {
  return [
    '## Code Review Request', '', 'Mode: custom instructions.', '',
    '## Distribution', '',
    'Use `task`: `agent: "reviewer"`, `tasks` array. Create exactly **1 reviewer task**; assignment MUST include custom instructions.',
    '', '## Reviewer Instructions', '',
    'Reviewer MUST:',
    '1. Follow custom instructions.',
    '2. Read referenced files/workspace context needed to evaluate them.',
    '3. Use incremental `yield` sections for findings and verdict fields; do NOT call a separate finding tool.',
    '', '## Custom Instructions', '', input.instructions.trim(),
  ].join('\n');
}

/** 构建无头 review 提示（单 reviewer，可带 focus） */
export function buildHeadlessReviewPrompt(input: { focus?: string } = {}): string {
  const parts = [
    '## Code Review Request', '', 'Mode: headless review request.', '',
    'Distribution: Use `task` with `agent: "reviewer"` and a `tasks` array; create exactly **1 reviewer task** for recent code changes.',
  ];
  const focus = input.focus?.trim();
  if (focus) {
    parts.push('', `Focus: ${focus}`);
  }
  return parts.join('\n');
}
