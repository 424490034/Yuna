/**
 * ProblemsPanel — 底部面板「问题」视图（markers 同口径聚合）。
 *
 * 与侧栏 Problems 分节双入口同口径：数据链路复用 useWorkspaceProblems
 * （订阅 Monaco markers → 工作区归属过滤 → 错误优先排序），点击行跳转编辑器。
 */

import { memo, useCallback, useMemo, useState } from 'react';
import { useWorkspaceProblems } from '../../../../../../../agent-chat/src/hooks/useWorkspaceProblems';
import type { WorkspaceProblem } from '../../../../../../../agent-chat/src/hooks/useWorkspaceProblems';
import type { YunaFolder } from '../../../../../../../agent-chat/src/utils/workspaceFolders';

/** 问题面板入参 */
export interface ProblemsPanelProps {
  /** 多根 folder 列表（问题归属聚合） */
  folders: YunaFolder[];
  /** 工作区路径（未打开为 null） */
  workspace: string | null;
  /** 文案函数 */
  t: (key: string, params?: Record<string, string | number>) => string;
  /** 点击问题行跳转编辑器 */
  onOpenProblem: (rel: string, rootKey: string, line: number) => void;
}

/** 严重度元数据（点标类名 + 计数展示序） */
const SEVERITY_CLASS: Record<WorkspaceProblem['severity'], string> = {
  error: 'is-error',
  warning: 'is-warning',
  info: 'is-info',
};

/** 文件分组 */
interface PanelProblemGroup {
  /** 分组键 */
  key: string;
  /** 文件名 */
  name: string;
  /** 相对路径 */
  rel: string;
  /** 组内问题 */
  problems: WorkspaceProblem[];
  /** 各严重度计数 */
  counts: { error: number; warning: number; info: number };
}

/** 按文件分组（保持上游错误优先序） */
function groupByFile(problems: WorkspaceProblem[]): PanelProblemGroup[] {
  const groups: PanelProblemGroup[] = [];
  const index = new Map<string, PanelProblemGroup>();
  for (const problem of problems) {
    const key = `${problem.rootKey}:${problem.rel}`;
    let group = index.get(key);
    if (!group) {
      const segments = problem.rel.split('/');
      group = {
        key,
        name: segments[segments.length - 1] ?? problem.rel,
        rel: problem.rel,
        problems: [],
        counts: { error: 0, warning: 0, info: 0 },
      };
      index.set(key, group);
      groups.push(group);
    }
    group.problems.push(problem);
    group.counts[problem.severity] += 1;
  }
  return groups;
}

/** 问题面板（分组树 + 严重度徽标 + 行跳转；与侧栏双入口同域） */
export const ProblemsPanel = memo(function ProblemsPanel({
  folders,
  workspace,
  t,
  onOpenProblem,
}: ProblemsPanelProps) {
  // 折叠分组集合（默认全展开）
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  // info markers 同口径订阅：与侧栏 Problems 分节共用 useWorkspaceProblems 数据链路
  const { problems } = useWorkspaceProblems(folders, workspace);

  // 分组视图
  const groups = useMemo(() => groupByFile(problems), [problems]);

  /** 切换分组折叠 */
  const toggleGroup = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  if (problems.length === 0) {
    return <div className="ref-panel-problems-empty">{t('app.problemsEmpty')}</div>;
  }
  return (
    <div className="ref-panel-problems" role="tree">
      {groups.map((group) => {
        const isCollapsed = collapsed.has(group.key);
        return (
          <div key={group.key} className="ref-panel-problems-group">
            <button
              type="button"
              className="ref-panel-problems-group-head"
              aria-expanded={!isCollapsed}
              title={group.rel}
              onClick={() => toggleGroup(group.key)}
            >
              <span className={`ref-problems-chev ${isCollapsed ? 'is-collapsed' : ''}`} aria-hidden>
                ▸
              </span>
              <span className="ref-panel-problems-group-name">{group.name}</span>
              <span className="ref-panel-problems-group-counts" aria-hidden>
                {group.counts.error > 0 ? (
                  <span className="ref-problems-badge ref-problems-badge--error">{group.counts.error}</span>
                ) : null}
                {group.counts.warning > 0 ? (
                  <span className="ref-problems-badge ref-problems-badge--warning">{group.counts.warning}</span>
                ) : null}
                {group.counts.info > 0 ? (
                  <span className="ref-problems-badge ref-problems-badge--info">{group.counts.info}</span>
                ) : null}
              </span>
            </button>
            {!isCollapsed
              ? group.problems.map((problem, index) => (
                  <button
                    key={`${problem.resource}:${problem.line}:${problem.column}:${index}`}
                    type="button"
                    className={`ref-panel-problems-row ${SEVERITY_CLASS[problem.severity]}`}
                    title={problem.message}
                    onClick={() => onOpenProblem(problem.rel, problem.rootKey, problem.line)}
                  >
                    <span className="ref-problems-dot" aria-hidden />
                    <span className="ref-panel-problems-message">{problem.message}</span>
                    <span className="ref-panel-problems-meta">
                      {problem.line}:{problem.column}
                      {problem.source ? ` · ${problem.source}` : ''}
                    </span>
                  </button>
                ))
              : null}
          </div>
        );
      })}
    </div>
  );
});
