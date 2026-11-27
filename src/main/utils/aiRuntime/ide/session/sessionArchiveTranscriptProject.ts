/**
 * archive 转录条目投影
 *
 * 口径：
 * - 会话 entry 投影为渲染项，用户消息用于判定轮次边界；
 * - 结构化块优先，工具调用与结果保留 toolCallId 供后续配对；
 * - 知识性事件（压缩/分叉/模型变更等）压成一行注记。
 */

import type { SessionEntry } from './sessionEntriesCore';
import type { TranscriptItem } from './sessionArchiveTranscriptTypes';

/** 安全序列化 */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 结果载荷转文本 */
function outputText(output: unknown): string {
  return typeof output === 'string' ? output : safeJson(output);
}

/** 取消息可读正文（结构化文本块优先） */
function messageText(entry: { content: string; blocks?: readonly { type: string; text?: string }[] }): string {
  const blocks = entry.blocks;
  if (blocks && blocks.length > 0) {
    const texts = blocks
      .filter((block) => block.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text ?? '');
    if (texts.length > 0) {
      return texts.join('\n').trim();
    }
  }
  return entry.content.trim();
}

/** 判断 entry 是否为开启新轮次的用户消息 */
export function isUserPromptEntry(entry: SessionEntry): boolean {
  return entry.kind === 'message' && entry.role === 'user' && messageText(entry).length > 0;
}

/** 消息 entry 投影为渲染项 */
function messageItems(entry: Extract<SessionEntry, { kind: 'message' }>): TranscriptItem[] {
  const at = entry.timestamp;
  if (entry.role === 'user') {
    const text = messageText(entry);
    return text ? [{ kind: 'user', at, text }] : [];
  }
  if (entry.role === 'tool') {
    const items: TranscriptItem[] = [];
    for (const block of entry.blocks ?? []) {
      if (block.type === 'tool-result') {
        items.push({
          kind: 'result',
          at,
          text: outputText(block.output),
          tool: block.toolName,
          toolCallId: block.toolCallId,
        });
      }
    }
    if (items.length === 0 && entry.content.trim()) {
      const toolName = (entry as unknown as { toolName?: unknown }).toolName;
      items.push({
        kind: 'result',
        at,
        text: entry.content.trim(),
        ...(typeof toolName === 'string' ? { tool: toolName } : {}),
      });
    }
    return items;
  }
  if (entry.role === 'system') {
    return entry.content.trim()
      ? [{ kind: 'note', at, text: entry.content.trim(), note: 'system' }]
      : [];
  }
  const items: TranscriptItem[] = [];
  const blocks = entry.blocks ?? [];
  for (const block of blocks) {
    if (block.type === 'text' && block.text.trim()) {
      items.push({ kind: 'assistant', at, text: block.text.trim() });
    } else if (block.type === 'thinking' && block.text.trim()) {
      items.push({ kind: 'thinking', at, text: block.text.trim() });
    } else if (block.type === 'tool-call') {
      items.push({
        kind: 'call',
        at,
        text: block.toolName,
        tool: block.toolName,
        toolCallId: block.toolCallId,
        args: block.input,
        hasArgs: true,
      });
    } else if (block.type === 'tool-result') {
      items.push({
        kind: 'result',
        at,
        text: outputText(block.output),
        tool: block.toolName,
        toolCallId: block.toolCallId,
      });
    } else if (block.type === 'image') {
      items.push({ kind: 'note', at, text: `[图片 ${block.mediaType}，${block.data.length} 字符]`, note: 'image' });
    } else if (block.type === 'image-ref') {
      items.push({ kind: 'note', at, text: `[图片引用 ${block.relPath}]`, note: 'image' });
    } else if (block.type === 'file-ref') {
      items.push({ kind: 'note', at, text: `[文件引用 ${block.relPath}]`, note: 'file' });
    }
  }
  if (items.length === 0 && entry.content.trim()) {
    items.push({ kind: 'assistant', at, text: entry.content.trim() });
  }
  return items;
}

/** 单条 entry 投影为渲染项 */
export function transcriptItemsOf(entry: SessionEntry): TranscriptItem[] {
  const at = entry.timestamp;
  if (entry.kind === 'message') {
    return messageItems(entry);
  }
  if (entry.kind === 'custom_message') {
    const text = entry.content.trim();
    return text ? [{ kind: 'note', at, text, note: `custom:${entry.role}` }] : [];
  }
  if (entry.kind === 'compaction') {
    return [{ kind: 'note', at, text: entry.summary, note: 'compaction' }];
  }
  if (entry.kind === 'branch_summary') {
    return [{ kind: 'note', at, text: entry.summary, note: 'branch' }];
  }
  if (entry.kind === 'reset_boundary') {
    return [{ kind: 'note', at, text: '重置边界', note: 'reset' }];
  }
  if (entry.kind === 'budget_trim') {
    return [{ kind: 'note', at, text: `${entry.changes.length} 条裁剪`, note: 'trim' }];
  }
  if (entry.kind === 'model_change') {
    return [{ kind: 'note', at, text: entry.modelId, note: 'model' }];
  }
  if (entry.kind === 'thinking_level_change') {
    return [{ kind: 'note', at, text: entry.level, note: 'thinking' }];
  }
  return [];
}
