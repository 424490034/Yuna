import { ClipboardList } from 'lucide-react';
import type { PlanEntry } from '@agentclientprotocol/sdk';
import type { PlanItem } from '../../lib/acp/timeline-types';
import { cn } from '../../lib/utils';

function entryRecord(entry: PlanEntry): Record<string, unknown> {
  return entry && typeof entry === 'object' ? entry as Record<string, unknown> : {};
}

function entryText(entry: PlanEntry, fallback: string): string {
  const record = entryRecord(entry);
  for (const key of ['content', 'title', 'description', 'text', 'message']) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return fallback;
}

function entryStatusKey(entry: PlanEntry): string | null {
  const status = entryRecord(entry).status;
  if (status === 'in_progress') return '运行中';
  if (status === 'pending') return '等待中';
  if (status === 'completed') return '已完成';
  if (status === 'failed') return '失败';
  if (status === 'cancelled') return '已取消';
  return null;
}

function entryStatusClasses(key: string): string {
  if (key === '运行中') return 'text-blue-700 dark:text-blue-400 bg-black/5 dark:bg-white/10';
  if (key === '已完成') return 'text-green-700 dark:text-green-400 bg-black/5 dark:bg-white/10';
  if (key === '失败' || key === '已取消') return 'text-red-700 dark:text-red-400 bg-black/5 dark:bg-white/10';
  return 'text-amber-700 dark:text-amber-400 bg-black/5 dark:bg-white/10';
}

export function AcpPlanItem({ item }: { item: PlanItem }) {
  return (
    <div
      data-testid="acp-plan-item"
      className="rounded-2xl border border-black/10 bg-surface-modal px-4 py-3 shadow-sm dark:border-white/10"
    >
      <div className="mb-2 flex items-center gap-2 text-muted-foreground">
        <ClipboardList className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="text-xs font-medium uppercase tracking-wide">{'计划'}</span>
      </div>
      <div className="space-y-2">
        {item.entries.map((entry, index) => {
          const statusKey = entryStatusKey(entry);
          return (
            <div key={index} className="flex min-w-0 items-start gap-2 rounded-xl bg-black/5 px-3 py-2 dark:bg-white/10">
              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground/60" aria-hidden="true" />
              <span className="min-w-0 flex-1 break-words text-sm text-foreground">{entryText(entry, '计划')}</span>
              {statusKey && (
                <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium uppercase tracking-wide', entryStatusClasses(statusKey))}>
                  {statusKey}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
