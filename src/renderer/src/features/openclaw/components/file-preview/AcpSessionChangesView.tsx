/**
 * 会话文件变更视图
 * 展示 ACP 会话中所有文件变更的分组列表，支持展开/折叠和差异对比
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  buildAcpTurnFileChanges,
  type AcpSessionFileGroup,
} from '../../lib/acp/openclaw-file-activities';
import { cn } from '../../lib/utils';
import { MaterialFileIcon } from './MaterialFileIcon';
import { MonacoDiffViewer } from './MonacoDiffViewer';

/* 变更焦点类型 */
export interface ChangeFocus {
  relativePath: string;
  turnId?: string;
}

function activityElementId(sequence: number): string {
  return `acp-change-activity-${sequence}`;
}

function fileGroupElementId(relativePath: string): string {
  return `acp-change-file-${encodeURIComponent(relativePath)}`;
}

export function AcpSessionChangesView({
  fileGroups,
  uniqueFileCount,
  focus,
}: {
  fileGroups: AcpSessionFileGroup[];
  uniqueFileCount: number;
  focus?: ChangeFocus | null;
}) {
  const [collapsedPaths, setCollapsedPaths] = useState<Set<string>>(() => new Set());
  const scrolledRef = useRef(false);

  const displayGroups = useMemo(
    () =>
      fileGroups.map((group) => ({
        ...group,
        changes: buildAcpTurnFileChanges(group.activities),
      })),
    [fileGroups],
  );

  /* 自动滚动到焦点变更 */
  useLayoutEffect(() => {
    if (!focus || scrolledRef.current) return;
    const group = displayGroups.find((candidate) => candidate.relativePath === focus.relativePath);
    if (!group) return;
    if (focus.turnId) {
      const change = group.changes.find((c) => c.turnId === focus.turnId);
      if (change) {
        const el = document.getElementById(activityElementId(change.sequence));
        if (el) {
          el.scrollIntoView({ block: 'nearest' });
          scrolledRef.current = true;
          return;
        }
      }
    }
    const firstChange = group.changes[0];
    if (firstChange) {
      const el = document.getElementById(activityElementId(firstChange.sequence));
      if (el) {
        el.scrollIntoView({ block: 'nearest' });
        scrolledRef.current = true;
      }
    }
  }, [displayGroups, focus]);

  if (fileGroups.length === 0) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
        暂无文件变更
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b border-black/5 px-4 py-3 text-sm font-medium text-foreground dark:border-white/10">
        共 {uniqueFileCount} 个文件变更
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {displayGroups.map((group) => {
          const expanded = !collapsedPaths.has(group.relativePath);
          return (
            <section
              key={group.relativePath}
              id={fileGroupElementId(group.relativePath)}
              data-testid="acp-change-file-group"
              data-path={group.relativePath}
              className="overflow-hidden rounded-xl border border-black/10 bg-surface-modal dark:border-white/10"
            >
              <button
                type="button"
                data-testid={`acp-change-file-${group.relativePath}`}
                aria-expanded={expanded}
                onClick={() => {
                  setCollapsedPaths((current) => {
                    const next = new Set(current);
                    if (expanded) next.add(group.relativePath);
                    else next.delete(group.relativePath);
                    return next;
                  });
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-white/5"
              >
                <ChevronDown
                  className={cn(
                    'h-4 w-4 shrink-0 text-muted-foreground transition-transform',
                    !expanded && '-rotate-90',
                  )}
                />
                <MaterialFileIcon
                  filename={group.relativePath.split('/').at(-1) ?? group.relativePath}
                  className="h-4 w-4"
                />
                <span className="min-w-0 truncate font-mono text-xs text-foreground">
                  {group.relativePath}
                </span>
              </button>
              {expanded && (
                <div className="space-y-3 border-t border-black/5 p-3 dark:border-white/10">
                  {group.changes.map((change, changeIndex) => (
                    <div
                      key={change.turnId}
                      id={activityElementId(change.sequence)}
                      data-testid={`acp-change-activity-${change.sequence}`}
                      data-turn-id={change.turnId}
                      data-activity-sequence={change.activities.map((a) => a.sequence).join(',')}
                      className="space-y-2"
                    >
                      <div className="text-xs text-muted-foreground">
                        变更记录 #{changeIndex + 1}
                      </div>
                      {change.diff ? (
                        <div className="h-64 overflow-hidden rounded-lg border border-black/10 dark:border-white/10">
                          <MonacoDiffViewer
                            filePath={group.relativePath}
                            originalContent={change.diff.oldText}
                            modifiedContent={change.diff.newText}
                          />
                        </div>
                      ) : (
                        <div className="rounded-lg bg-surface-input px-3 py-4 text-sm text-muted-foreground">
                          无法加载差异对比
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}