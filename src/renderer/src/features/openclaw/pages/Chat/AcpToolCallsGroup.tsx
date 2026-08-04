/**
 * AcpToolCallsGroup 组件
 * 将连续多个工具调用聚合成可折叠的分组摘要，减少视觉噪音
 */
import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import type { ToolCallItem } from '../../lib/acp/timeline-types';
import { cn } from '../../lib/utils';
import { AcpToolCallCard } from './AcpToolCallCard';

/* 分组自动折叠延迟（毫秒） */
const TOOL_GROUP_AUTO_COLLAPSE_DELAY_MS = 1_000;

/**
 * 工具调用分组容器
 * @param items 连续的工具调用项
 * @param collapsedByDefault 是否默认折叠
 */
export function AcpToolCallsGroup({
  items,
  collapsedByDefault = false,
}: {
  items: ToolCallItem[];
  collapsedByDefault?: boolean;
}) {
  /* 历史工具调用默认折叠 */
  const shouldStartCollapsed = collapsedByDefault || items.every((item) => item.historical);
  const [expanded, setExpanded] = useState(!shouldStartCollapsed);
  const [manualOverride, setManualOverride] = useState(false);

  /* 完成后延迟自动折叠，避免打断用户阅读 */
  useEffect(() => {
    if (manualOverride || !collapsedByDefault || items.every((item) => item.historical)) return;

    const timer = window.setTimeout(() => {
      setExpanded(false);
    }, TOOL_GROUP_AUTO_COLLAPSE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [collapsedByDefault, items, manualOverride]);

  /* 折叠/展开的中文提示 */
  const toggleLabel = expanded ? '收起工具调用分组' : '展开工具调用分组';
  const summary = `${items.length} 个工具调用`;

  /* 折叠态：渲染单个摘要按钮 */
  if (!expanded) {
    return (
      <button
        type="button"
        data-testid="acp-tool-calls-group"
        data-collapsed="true"
        onClick={() => {
          setManualOverride(true);
          setExpanded(true);
        }}
        aria-label={toggleLabel}
        title={toggleLabel}
        className="group flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:hover:bg-white/10"
      >
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        <Wrench className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium">
          {summary}
        </span>
      </button>
    );
  }

  /* 展开态：渲染分组标题 + 内嵌的工具调用卡片 */
  return (
    <div data-testid="acp-tool-calls-group" data-collapsed="false" className="flex w-full flex-col gap-0">
      <button
        type="button"
        data-testid="acp-tool-calls-group-collapse"
        onClick={() => {
          setManualOverride(true);
          setExpanded(false);
        }}
        aria-label={toggleLabel}
        title={toggleLabel}
        className="group flex w-full items-center gap-2 rounded-lg px-1 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 dark:hover:bg-white/10"
      >
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Wrench className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium">
          {summary}
        </span>
      </button>

      <div className={cn('grid transition-[grid-template-rows] duration-200 ease-out', 'grid-rows-[1fr]')}>
        <div className="min-h-0 overflow-hidden">
          <div className="mt-1 flex flex-col gap-0.5">
            {items.map((item) => (
              <div key={item.id} data-acp-item-id={item.id} className="w-full">
                <AcpToolCallCard item={item} grouped />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
