// info 转录时间线模型：把连续的步骤事件折叠成“N 步”卡片，并按正文/思考/中止切分
import type { Point, StepDescription } from './describe';
import { describeStep } from './describe';

/** 一个工具步骤的状态 */
export type StepStatus = 'running' | 'done' | 'error';

/** 事件流中的一条记录（由面板帧累积而来） */
export type TimelineEvent =
  | { id: string; kind: 'user'; text: string }
  | { id: string; kind: 'reply'; text: string; streaming: boolean }
  | { id: string; kind: 'thinking'; text: string }
  | {
      id: string;
      kind: 'step';
      name?: string;
      args?: unknown;
      intent?: string;
      status: StepStatus;
      error?: string;
      point?: Point;
      result?: string;
      success?: boolean;
      detail?: unknown;
      inputStream?: string;
    }
  | { id: string; kind: 'stopped'; reason: 'error' | 'aborted'; message?: string }
  | { id: string; kind: 'divider'; label: string; detail?: string }
  | { id: string; kind: 'marker'; label: string };

/** 步骤组中的工具步骤 */
export interface StepRow {
  kind: 'step';
  id: string;
  name: string;
  args: unknown;
  intent: string | undefined;
  status: StepStatus;
  error: string | undefined;
  point: Point | undefined;
  result: string | undefined;
  success: boolean | undefined;
  detail: unknown;
  inputStream: string | undefined;
  description: StepDescription;
}

/** 步骤组中的思考行 */
export interface ThoughtRow {
  kind: 'thought';
  id: string;
  thought: string;
}

/** 步骤组内的一行 */
export type GroupRow = StepRow | ThoughtRow;

/** 转录区渲染的一项 */
export type TimelineItem =
  | { kind: 'user'; key: string; text: string }
  | { kind: 'reply'; key: string; text: string; streaming: boolean }
  | { kind: 'thinking'; key: string; text: string }
  | { kind: 'steps'; key: string; rows: GroupRow[]; stepCount: number; running: boolean }
  | { kind: 'stopped'; key: string; reason: 'error' | 'aborted'; message: string | undefined }
  | { kind: 'divider'; key: string; label: string; detail: string | undefined }
  | { kind: 'marker'; key: string; label: string };

/** 收窄到工具步骤 */
export function isStep(row: GroupRow): row is StepRow {
  return row.kind === 'step';
}

/**
 * 把事件流折叠为转录项
 * @param events 事件流
 * @returns 转录项列表
 */
export function buildTimeline(events: readonly TimelineEvent[]): TimelineItem[] {
  const items: TimelineItem[] = [];
  let group: Extract<TimelineItem, { kind: 'steps' }> | null = null;
  for (const event of events) {
    if (event.kind === 'step') {
      if (group === null) {
        group = { kind: 'steps', key: `steps-${event.id}`, rows: [], stepCount: 0, running: false };
        items.push(group);
      }
      group.rows.push({
        kind: 'step',
        id: event.id,
        name: event.name ?? '',
        args: event.args,
        intent: event.intent,
        status: event.status,
        error: event.error,
        point: event.point,
        result: event.result,
        success: event.success,
        detail: event.detail,
        inputStream: event.inputStream,
        description: describeStep(event.name, event.args, event.intent),
      });
      group.stepCount += 1;
      if (event.status === 'running') {
        group.running = true;
      }
      continue;
    }
    if (event.kind === 'thinking' && group !== null) {
      // info 两次工具调用之间的思考留在组内，作为低调的 thought 行
      group.rows.push({ kind: 'thought', id: event.id, thought: event.text });
      continue;
    }
    group = null;
    switch (event.kind) {
      case 'user':
        items.push({ kind: 'user', key: event.id, text: event.text });
        break;
      case 'reply':
        items.push({ kind: 'reply', key: event.id, text: event.text, streaming: event.streaming });
        break;
      case 'thinking':
        items.push({ kind: 'thinking', key: event.id, text: event.text });
        break;
      case 'stopped':
        items.push({ kind: 'stopped', key: event.id, reason: event.reason, message: event.message });
        break;
      case 'divider':
        items.push({ kind: 'divider', key: event.id, label: event.label, detail: event.detail });
        break;
      case 'marker':
        items.push({ kind: 'marker', key: event.id, label: event.label });
        break;
      default:
        break;
    }
  }
  return items;
}

/** 把转录项导出为 Markdown（供复制/导出） */
export function transcriptMarkdown(items: readonly TimelineItem[]): string {
  const out: string[] = [];
  for (const item of items) {
    switch (item.kind) {
      case 'user':
        out.push(`## 你\n\n${item.text}`);
        break;
      case 'reply':
        out.push(item.text.trim());
        break;
      case 'steps':
        out.push(
          item.rows
            .filter(isStep)
            .map((row) => `- ${row.status === 'error' ? '✗' : '✓'} ${row.description.done}`)
            .join('\n'),
        );
        break;
      case 'stopped':
        out.push(`_${item.reason === 'aborted' ? '已中止' : '出错'}${item.message ? `：${item.message}` : ''}_`);
        break;
      default:
        break;
    }
  }
  return `${out.filter((part) => part !== '').join('\n\n')}\n`;
}
