/**
 * Claude 转录条目原语
 *
 * 口径：
 * - 生成不重复的条目 id；
 * - 把 `!` 命令片段还原为 bash 调用/结果条目（命令与输出分开到达，需配对）。
 */

import type { SessionEntry } from './sessionEntriesCore';
import type { ForeignJsonRecord } from './foreignSessionRecordCore';
import type { ForeignSkippedRecord } from './foreignSessionTypes';
import type { ClaudeBashModePart } from './foreignSessionClaudeTextCore';

/** `!` 命令配对状态（命令记录与输出记录分开到达） */
export interface ClaudeBashState {
  /** 等待输出的 bash 调用 id */
  pendingCallId: string | null;
}

/** 生成不重复的条目 id */
export function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let suffix = 2;
  while (used.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  used.add(id);
  return id;
}

/** 还原 `!` 命令片段为 bash 调用/结果条目 */
export function pushClaudeBashPart(input: {
  record: ForeignJsonRecord;
  entries: SessionEntry[];
  skipped: ForeignSkippedRecord[];
  used: Set<string>;
  bashState: ClaudeBashState;
  bash: ClaudeBashModePart;
  parentId: string | null;
  timestamp: number;
  sourceUuid: string;
  lastModel?: string;
}): { parentId: string | null; lastModel?: string; messageCount: number } {
  const { record, entries, skipped, used, bashState, bash, parentId, timestamp, sourceUuid, lastModel } = input;
  // info 命令本体 → assistant 侧 bash 调用卡
  if ('command' in bash) {
    const callId = uniqueId(`claude-${sourceUuid}-bash`, used);
    const entryId = uniqueId(`claude-${sourceUuid}-${record.line}`, used);
    entries.push({
      id: entryId,
      parentId,
      timestamp,
      kind: 'message',
      role: 'assistant',
      content: '',
      blocks: [{ type: 'tool-call', toolCallId: callId, toolName: 'bash', input: { command: bash.command } }],
    });
    bashState.pendingCallId = callId;
    return { parentId: entryId, lastModel, messageCount: 1 };
  }
  // info 输出 → tool 侧 bash 结果卡（需配对到命令）
  if (!bashState.pendingCallId) {
    skipped.push({ line: record.line, reason: 'orphan-bash-output', detail: '无命令对应的 bash 输出' });
    return { parentId, lastModel, messageCount: 0 };
  }
  const entryId = uniqueId(`claude-${sourceUuid}-${record.line}`, used);
  entries.push({
    id: entryId,
    parentId,
    timestamp,
    kind: 'message',
    role: 'tool',
    content: '',
    blocks: [{ type: 'tool-result', toolCallId: bashState.pendingCallId, toolName: 'bash', output: bash.output }],
  });
  bashState.pendingCallId = null;
  return { parentId: entryId, lastModel, messageCount: 1 };
}
