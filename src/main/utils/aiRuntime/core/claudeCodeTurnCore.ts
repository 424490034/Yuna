/**
 * Claude Code 2.1.336 每请求归因（纯核心，无 IO）
 *
 * 从 Anthropic wire messages 推导：请求类别、prompt id、轮次位置、已用工具；
 * 产出 x-claude-* 归因头、billing 头字段（prompt+turn）与 diagnostics 字段。
 * 上一请求/响应 id 不在 wire messages 中，按缺省省略；diagnostics 的
 * previous_message_id 首轮为 null。
 */

import { createHash, randomUUID } from 'node:crypto';
import {
  CLAUDE_CODE_SYSTEM_INSTRUCTION,
  CLAUDE_BILLING_HEADER_PREFIX,
  CLAUDE_TOOL_PREFIX,
  getClaudeCodeVersion,
} from './claudeCodeFingerprintCore';

/** 单条 wire 内容块（只取文本/工具名） */
interface WireContentBlock {
  type?: unknown;
  text?: unknown;
  name?: unknown;
}

/** 单条 wire 消息 */
export interface ClaudeWireMessage {
  role?: unknown;
  content?: unknown;
}

/** 请求类别 */
export type ClaudeCodeRequestClass = 'main' | 'auxiliary';

/** 一次请求的归因 */
export interface ClaudeCodeTurn {
  requestClass: ClaudeCodeRequestClass;
  promptId?: string;
  turnOrigin?: 'human';
  position?: { promptIndex: number; turnIndex: number };
  toolsUsed: string;
}

/** 归因头（x-app 之后按发送顺序；x-client-request-id 每次新生成） */
export function claudeCodeTurnHeaders(turn: ClaudeCodeTurn): Record<string, string> {
  return {
    'x-claude-1p-request-class': turn.requestClass === 'main' ? 'main' : 'summary-extraction',
    ...(turn.promptId ? { 'x-claude-code-prompt-id': turn.promptId } : {}),
    'x-claude-code-request-class': turn.requestClass,
    'x-claude-code-sandy-plover': turn.toolsUsed,
    'x-client-request-id': randomUUID(),
  };
}

/** billing 头内跟随 cch 的归因字段（每项 ` key=value;`） */
export function claudeCodeBillingFields(turn: ClaudeCodeTurn): string {
  let fields = '';
  if (turn.promptId) fields += ` cc_prompt_id=${turn.promptId};`;
  if (turn.turnOrigin) fields += ` cc_turn_origin=${turn.turnOrigin};`;
  if (turn.position) {
    fields += ` cc_prompt_index=${turn.position.promptIndex};`;
    fields += ` cc_turn_index=${turn.position.turnIndex};`;
  }
  return fields;
}

/** 请求 diagnostics 字段（仅 agent-loop 请求；首轮 previous_message_id 为 null） */
export function claudeCodeDiagnostics(
  turn: ClaudeCodeTurn,
): { previous_message_id: string | null } | undefined {
  return turn.requestClass === 'main' ? { previous_message_id: null } : undefined;
}

/** 从消息内容提取文本片段 */
function readTexts(content: unknown): string[] {
  if (typeof content === 'string') {
    return [content];
  }
  if (!Array.isArray(content)) {
    return [];
  }
  const texts: string[] = [];
  for (const part of content) {
    if (part && typeof part === 'object') {
      const text = (part as WireContentBlock).text;
      if (typeof text === 'string') {
        texts.push(text);
      }
    }
  }
  return texts;
}

/** 从 assistant 消息收集已用工具（加线上前缀、去重并限额） */
function collectToolsUsed(messages: readonly ClaudeWireMessage[]): string {
  const seen = new Set<string>();
  const entries: string[] = [];
  let bytes = 2;
  for (const message of messages) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      if (!part || typeof part !== 'object') {
        continue;
      }
      const block = part as WireContentBlock;
      if (block.type !== 'tool_use' || typeof block.name !== 'string') {
        continue;
      }
      const name = `${CLAUDE_TOOL_PREFIX}${block.name}`;
      if (seen.has(name) || Buffer.byteLength(name) > 256) {
        continue;
      }
      const entry = JSON.stringify({ name });
      const entryBytes = Buffer.byteLength(entry) + (entries.length > 0 ? 1 : 0);
      if (entries.length >= 64 || bytes + entryBytes > 7168) {
        return `[${entries.join(',')}]`;
      }
      seen.add(name);
      entries.push(entry);
      bytes += entryBytes;
    }
  }
  return `[${entries.join(',')}]`;
}

/** 由会话与请求文本派生稳定的 v4 形状 prompt UUID */
function promptUuid(sessionId: string, seedText: string, turnIndex: number): string {
  const hex = createHash('sha256')
    .update(`claude-code-prompt\u0000${sessionId}\u0000${seedText}\u0000${turnIndex}`)
    .digest('hex');
  const variant = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * 从请求消息推导归因。
 *
 * @param messages wire 消息
 * @param options 会话标识
 * @returns 归因结果
 */
export function resolveClaudeCodeTurn(
  messages: readonly ClaudeWireMessage[],
  options: { sessionId?: string },
): ClaudeCodeTurn {
  const toolsUsed = collectToolsUsed(messages);
  let turnIndex = 0;
  let firstUserText = '';
  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }
    turnIndex += 1;
    if (!firstUserText) {
      firstUserText = readTexts(message.content)[0] ?? '';
    }
  }
  if (turnIndex === 0) {
    return { requestClass: 'main', toolsUsed };
  }
  return {
    requestClass: 'main',
    promptId: promptUuid(options.sessionId ?? '', firstUserText, turnIndex),
    turnOrigin: 'human',
    position: { promptIndex: 1, turnIndex },
    toolsUsed,
  };
}

/** 构造 billing 系统块文本（cc_version + 指纹 + cch 占位 + prompt/turn） */
export function buildClaudeBillingHeaderText(
  firstUserText: string,
  turn: ClaudeCodeTurn,
): string {
  const k = [4, 7, 20].map((i) => firstUserText[i] ?? '0').join('');
  const version = getClaudeCodeVersion();
  const versionSuffix = createHash('sha256')
    .update(`59cf53e54c78${k}${version}`)
    .digest('hex')
    .slice(0, 3);
  const turnFields = claudeCodeBillingFields(turn);
  return `${CLAUDE_BILLING_HEADER_PREFIX} cc_version=${version}.${versionSuffix}; cc_entrypoint=cli; cch=00000;${turnFields}`;
}

/** 构造 Claude Code 身份 system 段 */
export function buildClaudeIdentityText(): string {
  return CLAUDE_CODE_SYSTEM_INSTRUCTION;
}
