/**
 * SCM 视图模型装配 — 把 git status 分区转换为仓库/分组/资源模型。
 *
 * 纯函数无 IO：未跟踪文件的归属、空分组隐藏与分组顺序都在此处决定，
 * 视图组件只负责渲染与交互。
 */

import type {
  ScmGroup,
  ScmGroupId,
  ScmRepositoryModel,
  ScmResource,
  ScmResourceState,
  ScmSyncSummary,
  ScmUntrackedChanges,
} from './types';

/** 状态分区输入（与 git:status 响应字段一致） */
export interface ScmStatusInput {
  /** 当前分支 */
  branch: string;
  /** 已暂存路径 */
  stagedRels: readonly string[];
  /** 工作区变更路径（不含未跟踪） */
  unstagedRels: readonly string[];
  /** 未跟踪路径 */
  untrackedRels: readonly string[];
  /** 冲突路径 */
  conflictRels: readonly string[];
  /** 路径 → 两位状态 */
  pathStatus: Readonly<Record<string, { xy: string; label: string }>>;
  /** 逐条明细（重命名原路径 / 子模块标记） */
  entries?: ReadonlyArray<{ rel: string; renamedFrom?: string; isSubmodule?: boolean }>;
}

/** 仓库模型输入 */
export interface ScmRepositoryInput {
  rootKey: string;
  name: string;
  isRepo: boolean;
  status: ScmStatusInput;
  /** 操作进行中状态 */
  operation?: ScmRepositoryModel['operation'];
  /** 是否分离头指针 */
  isDetached?: boolean;
  /** 是否已有 HEAD 提交 */
  hasHead?: boolean;
  /** 上游同步摘要 */
  sync?: ScmSyncSummary;
  /** 未跟踪文件展示方式（默认 mixed） */
  untrackedChanges?: ScmUntrackedChanges;
  /** 暂存分组为空时是否仍显示 */
  alwaysShowStagedChangesGroup?: boolean;
}

/** 分组元信息：顺序、标题与空态规则 */
const GROUP_META: ReadonlyArray<{
  id: ScmGroupId;
  labelKey: string;
  hideWhenEmpty: boolean;
  multiDiff: boolean;
}> = [
  { id: 'merge', labelKey: 'scm.conflicts', hideWhenEmpty: true, multiDiff: false },
  { id: 'index', labelKey: 'scm.staged', hideWhenEmpty: true, multiDiff: true },
  { id: 'workingTree', labelKey: 'scm.unstaged', hideWhenEmpty: false, multiDiff: true },
  { id: 'untracked', labelKey: 'scm.untracked', hideWhenEmpty: true, multiDiff: true },
];

/** 取两位状态码（缺省回退空格位） */
function xyOf(status: ScmStatusInput, rel: string): string {
  return status.pathStatus[rel]?.xy ?? '  ';
}

/** 取徽标字母（缺省按状态推断） */
function labelOf(status: ScmStatusInput, rel: string, fallback: string): string {
  return status.pathStatus[rel]?.label ?? fallback;
}

/** 构造单个资源 */
function toResource(
  status: ScmStatusInput,
  rel: string,
  state: ScmResourceState,
  fallbackLabel: string,
): ScmResource {
  const entry = status.entries?.find((e) => e.rel === rel);
  return {
    rel,
    xy: xyOf(status, rel),
    label: labelOf(status, rel, fallbackLabel),
    state,
    renamedFrom: entry?.renamedFrom,
    isSubmodule: entry?.isSubmodule,
  };
}

/**
 * 按设置装配分组：
 * - mixed：未跟踪并入 Changes
 * - separate：独立 Untracked Changes 分组
 * - hidden：不展示未跟踪
 * 分组顺序固定 merge → index → workingTree → untracked，空分组按规则隐藏。
 */
export function buildScmGroups(
  status: ScmStatusInput,
  options: { untrackedChanges?: ScmUntrackedChanges; alwaysShowStagedChangesGroup?: boolean } = {},
): ScmGroup[] {
  const mode = options.untrackedChanges ?? 'mixed';
  const merge = status.conflictRels.map((rel) => toResource(status, rel, 'merge', 'U'));
  const index = status.stagedRels.map((rel) => toResource(status, rel, 'index', 'M'));
  const workingTreeResources = status.unstagedRels.map((rel) =>
    toResource(status, rel, 'workingTree', 'M'),
  );
  const untracked = status.untrackedRels.map((rel) => toResource(status, rel, 'untracked', 'U'));
  if (mode === 'mixed') {
    workingTreeResources.push(...untracked);
  }
  const resourcesByGroup: Record<ScmGroupId, ScmResource[]> = {
    merge,
    index,
    workingTree: workingTreeResources,
    untracked: mode === 'separate' ? untracked : [],
  };
  const groups: ScmGroup[] = [];
  for (const meta of GROUP_META) {
    const resources = resourcesByGroup[meta.id];
    // info 暂存分组在设置为常显时忽略空态隐藏
    const keepWhenEmpty =
      meta.id === 'index' && options.alwaysShowStagedChangesGroup === true;
    if (resources.length === 0 && meta.hideWhenEmpty && !keepWhenEmpty) {
      continue;
    }
    groups.push({
      id: meta.id,
      labelKey: meta.labelKey,
      resources,
      collapsedByDefault: false,
      multiDiff: meta.multiDiff,
    });
  }
  return groups;
}

/** 装配一个仓库的完整视图模型 */
export function buildRepositoryModel(input: ScmRepositoryInput): ScmRepositoryModel {
  const groups = input.isRepo
    ? buildScmGroups(input.status, {
        untrackedChanges: input.untrackedChanges,
        alwaysShowStagedChangesGroup: input.alwaysShowStagedChangesGroup,
      })
    : [];
  const totalChanges = groups.reduce((sum, group) => sum + group.resources.length, 0);
  return {
    rootKey: input.rootKey,
    name: input.name,
    isRepo: input.isRepo,
    branch: input.status.branch,
    isDetached: input.isDetached === true,
    hasHead: input.hasHead !== false,
    operation: input.operation ?? 'none',
    sync: input.sync ?? { hasUpstream: false, ahead: 0, behind: 0, upstream: '' },
    groups,
    totalChanges,
  };
}

/** 从分组中移除已消失的路径（多选清理用） */
export function pruneSelection(
  selected: ReadonlySet<string>,
  groups: readonly ScmGroup[],
): Set<string> {
  const alive = new Set<string>();
  for (const group of groups) {
    for (const resource of group.resources) {
      alive.add(resource.rel);
    }
  }
  const next = new Set<string>();
  for (const rel of selected) {
    if (alive.has(rel)) {
      next.add(rel);
    }
  }
  return next;
}
