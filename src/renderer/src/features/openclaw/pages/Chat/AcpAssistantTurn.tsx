import { useMemo } from 'react';
import { Sparkles } from 'lucide-react';
import type { AcpAssistantTurnDisplayGroup } from '../../lib/acp/timeline-groups';
import { AcpMessageSegment, AcpRenderPart, AcpAssistantHoverBar, clipboardTextForParts } from './AcpMessageSegment';
import { AcpPermissionCard } from './AcpPermissionCard';
import { AcpPlanItem } from './AcpPlanItem';
import { AcpThoughtBlock } from './AcpThoughtBlock';
import { AcpToolCallCard } from './AcpToolCallCard';
import { AcpToolCallsGroup } from './AcpToolCallsGroup';
import type { AcpTurnFileSummary } from '../../lib/acp/openclaw-file-activities';
import { AcpTurnFileActivity } from './AcpTurnFileActivity';
import { AcpAttachmentPart } from './AcpAttachmentPart';
import { AcpTurnTiming } from './AcpTurnTiming';
import type { AcpTurnTiming as AcpTurnTimingData } from '../../lib/acp/turn-timings';
import type { TimelineItem, ToolCallItem } from '../../lib/acp/timeline-types';

/* 渲染项：单条时间线条目或工具调用分组 */
type TurnRenderItem =
  | TimelineItem
  | { kind: 'tool-call-group'; id: string; items: ToolCallItem[] };

/**
 * 将连续的工具调用合并成分组，其余项保持原顺序
 * @param items 原始时间线条目
 * @returns 合并后的渲染项列表
 */
function partitionTurnItems(items: TimelineItem[]): TurnRenderItem[] {
  const result: TurnRenderItem[] = [];
  let toolRun: ToolCallItem[] = [];

  /* 将暂存工具调用作为一个分组推入结果 */
  const flushTools = () => {
    if (toolRun.length === 0) return;
    if (toolRun.length === 1) {
      result.push(toolRun[0]);
    } else {
      result.push({ kind: 'tool-call-group', id: `tool-group:${toolRun[0].id}`, items: [...toolRun] });
    }
    toolRun = [];
  };

  for (const item of items) {
    if (item.kind === 'tool-call') {
      toolRun.push(item);
      continue;
    }
    flushTools();
    result.push(item);
  }
  flushTools();
  return result;
}

/**
 * 判断分组是否已"安定"（可自动折叠）
 * @param toolItems 分组内的工具调用
 * @param timing 轮次计时信息
 * @param turnItems 本轮全部条目
 */
function isToolGroupSettled(
  toolItems: ToolCallItem[],
  timing: AcpTurnTimingData | undefined,
  turnItems: TimelineItem[],
): boolean {
  if (timing?.status === 'complete') return true;
  if (timing?.status === 'running') return false;
  if (toolItems.length > 0 && toolItems.every((item) => item.historical)) return true;

  const allFinished = toolItems.every((item) => item.status === 'completed' || item.status === 'failed');
  if (!allFinished) return false;

  const lastToolId = toolItems[toolItems.length - 1]?.id;
  const lastToolIndex = turnItems.findIndex((item) => item.id === lastToolId);
  const hasAssistantReplyAfter = turnItems.slice(lastToolIndex + 1).some(
    (item) => item.kind === 'message-segment' && item.role === 'assistant',
  );
  if (hasAssistantReplyAfter) return true;

  return turnItems.every((item) => item.kind === 'tool-call');
}

function assistantTurnClipboardText(group: AcpAssistantTurnDisplayGroup): string {
  const textSegments: string[] = [];

  for (const item of group.items) {
    if (item.kind !== 'message-segment' || item.role !== 'assistant') continue;

    const text = clipboardTextForParts(item.parts);
    if (text.trim().length > 0) textSegments.push(text);
  }

  return textSegments.join('\n\n');
}

export function AcpAssistantTurn({
  group,
  fileSummaries = [],
  workspaceRoot,
  onPermissionSelect,
  turnTiming,
}: {
  group: AcpAssistantTurnDisplayGroup;
  fileSummaries?: AcpTurnFileSummary[];
  workspaceRoot?: string;
  onPermissionSelect?: (requestId: string, optionId: string) => void;
  turnTiming?: AcpTurnTimingData;
}) {
  const clipboardText = useMemo(() => assistantTurnClipboardText(group), [group]);
  /* 将连续工具调用合并为分组，降低视觉噪音 */
  const renderItems = useMemo(() => partitionTurnItems(group.items), [group.items]);

  return (
    <div data-testid="acp-assistant-turn" className="group flex w-full justify-start gap-3">
      <div className="flex h-6 shrink-0 items-center" data-testid="acp-assistant-avatar" aria-hidden="true">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-black/5 text-foreground dark:bg-white/5">
          <Sparkles className="h-4 w-4" />
        </div>
        {turnTiming && (
          <AcpTurnTiming durationMs={turnTiming.status === 'complete' ? turnTiming.durationMs : 0} isRunning={turnTiming.status === 'running'} />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col items-start gap-3">
        {renderItems.map((item) => {
          if (item.kind === 'tool-call-group') {
            return (
              <div key={item.id} className="w-full">
                <AcpToolCallsGroup
                  items={item.items}
                  collapsedByDefault={isToolGroupSettled(item.items, turnTiming, group.items)}
                />
              </div>
            );
          }

          if (item.kind === 'message-segment') {
            if (item.role === 'user') return <AcpMessageSegment key={item.id} item={item} />;
            return (
              <div key={item.id} data-acp-item-id={item.id} data-testid="acp-assistant-message" className="flex min-w-0 flex-col gap-2">
                {item.parts.map((part, index) => (
                  <AcpRenderPart key={`${part.kind}:${index}`} part={part} tone="assistant" />
                ))}
              </div>
            );
          }

          if (item.kind === 'tool-call') {
            return (
              <div key={item.id} data-acp-item-id={item.id} className="-my-1 w-full">
                <AcpToolCallCard item={item} />
              </div>
            );
          }

          if (item.kind === 'permission') {
            return (
              <div key={item.id} data-acp-item-id={item.id} className="w-full">
                <AcpPermissionCard item={item} onSelect={onPermissionSelect} />
              </div>
            );
          }

          if (item.kind === 'thought') {
            return (
              <div key={item.id} data-acp-item-id={item.id} className="w-full">
                <AcpThoughtBlock item={item} />
              </div>
            );
          }

          if (item.kind === 'plan') {
            return (
              <div key={item.id} data-acp-item-id={item.id} className="w-full">
                <AcpPlanItem item={item} />
              </div>
            );
          }

          return null;
        })}

        {group.attachments.map((attachment) => (
          <AcpAttachmentPart key={attachment.attachmentId} part={attachment} />
        ))}

        {workspaceRoot && <AcpTurnFileActivity summaries={fileSummaries} workspaceRoot={workspaceRoot} />}

        {clipboardText.trim().length > 0 && (
          <div className="w-full">
            <AcpAssistantHoverBar text={clipboardText} />
          </div>
        )}
      </div>
    </div>
  );
}
