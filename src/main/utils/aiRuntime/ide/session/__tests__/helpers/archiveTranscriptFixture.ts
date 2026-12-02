/**
 * archive 转录测试夹具：写入真实 JSONL 会话文件
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';

import { encodeHeaderLine } from '../../sessionJsonlCore';
import { sessionFilePath } from '../../sessionStoreCore';

/** 测试 entry 形状 */
export interface FixtureEntry {
  /** entry id */
  id: string;
  /** 时间戳 */
  timestamp: number;
  /** 判别 */
  kind: string;
  /** 其余载荷 */
  [key: string]: unknown;
}

/** 写入会话文件 */
export async function writeSession(input: {
  root: string;
  threadId: string;
  workspaceKey?: string;
  title?: string;
  entries: readonly FixtureEntry[];
}): Promise<string> {
  const workspaceKey = input.workspaceKey ?? 'ws';
  const dir = path.join(input.root, workspaceKey);
  await fs.mkdir(dir, { recursive: true });
  const file = sessionFilePath({ root: input.root, workspaceKey, threadId: input.threadId });
  const header = encodeHeaderLine({
    threadId: input.threadId,
    workspaceKey,
    title: input.title ?? `会话 ${input.threadId}`,
    createdAt: 1,
  });
  const body = input.entries.map((entry) => JSON.stringify(entry)).join('\n');
  await fs.writeFile(file, `${header}${body}${body ? '\n' : ''}`, 'utf8');
  return file;
}

/** 用户消息 */
export function userEntry(id: string, at: number, content: string): FixtureEntry {
  return { id, timestamp: at, kind: 'message', role: 'user', content };
}

/** 助手消息 */
export function assistantEntry(input: {
  id: string;
  at: number;
  content?: string;
  blocks?: readonly Record<string, unknown>[];
}): FixtureEntry {
  return {
    id: input.id,
    timestamp: input.at,
    kind: 'message',
    role: 'assistant',
    content: input.content ?? '',
    ...(input.blocks ? { blocks: input.blocks } : {}),
  };
}

/** 工具结果消息 */
export function toolEntry(input: {
  id: string;
  at: number;
  toolCallId: string;
  toolName: string;
  output: unknown;
}): FixtureEntry {
  return {
    id: input.id,
    timestamp: input.at,
    kind: 'message',
    role: 'tool',
    content: '',
    blocks: [
      {
        type: 'tool-result',
        toolCallId: input.toolCallId,
        toolName: input.toolName,
        output: input.output,
      },
    ],
  };
}
