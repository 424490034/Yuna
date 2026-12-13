/**
 * claudeOAuthBodyCore — Claude OAuth 请求体归因改写（洋葱圈 Core 层，无 IO）
 *
 * 覆盖：billing 系统块（prompt+turn）、顶层 diagnostics（仅官方端点）、metadata.user_id。
 * 归因头所需的 ClaudeCodeTurn 一并返回，供 fetch 适配层复用。
 */

import {
  buildClaudeAccountMetadataUserId,
  rebindClaudeAccountMetadataUserId,
} from './providerAccountIdentityCore';
import {
  CLAUDE_BILLING_HEADER_PREFIX,
  isOfficialAnthropicBaseUrl,
} from './claudeCodeFingerprintCore';
import {
  buildClaudeBillingHeaderText,
  buildClaudeIdentityText,
  claudeCodeDiagnostics,
  resolveClaudeCodeTurn,
  type ClaudeCodeTurn,
  type ClaudeWireMessage,
} from './claudeCodeTurnCore';

/** 请求体形状（仅声明改写涉及的字段） */
export interface ClaudeOAuthPayload {
  messages?: ClaudeWireMessage[];
  system?: unknown;
  metadata?: { user_id?: unknown };
  diagnostics?: unknown;
}

/** 改写入参 */
export interface RewriteClaudeOAuthBodyInput {
  /** 原始请求体 */
  payload: ClaudeOAuthPayload;
  /** 请求 URL（官方端点判定） */
  url: string;
  /** 会话标识 */
  sessionId: string;
  /** 安装标识 */
  installId: string;
  /** 服务账户键 */
  accountKey: string;
}

/** 改写结果 */
export interface RewriteClaudeOAuthBodyResult {
  /** 序列化后的请求体 */
  body: string;
  /** 推导出的归因 */
  turn: ClaudeCodeTurn;
}

/** 把 system 字段归一为文本块数组 */
function normalizeSystemBlocks(system: unknown): Array<Record<string, unknown>> {
  if (typeof system === 'string') {
    return system ? [{ type: 'text', text: system }] : [];
  }
  if (Array.isArray(system)) {
    return system.filter(
      (block): block is Record<string, unknown> =>
        Boolean(block) && typeof block === 'object',
    );
  }
  return [];
}

/** 取首条 user 消息文本（billing 指纹种子） */
function firstUserText(messages: readonly ClaudeWireMessage[]): string {
  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }
    if (typeof message.content === 'string') {
      return message.content;
    }
    if (Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part && typeof part === 'object') {
          const text = (part as { text?: unknown }).text;
          if (typeof text === 'string') {
            return text;
          }
        }
      }
    }
  }
  return '';
}

/**
 * 改写 Claude OAuth 请求体并返回归因。
 *
 * @param input 改写入参
 * @returns 改写后的 body 与归因
 */
export function rewriteClaudeOAuthBody(
  input: RewriteClaudeOAuthBodyInput,
): RewriteClaudeOAuthBodyResult {
  const { payload, url, sessionId, installId, accountKey } = input;
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const turn = resolveClaudeCodeTurn(messages, { sessionId });
  const systemBlocks = normalizeSystemBlocks(payload.system);
  const firstText =
    typeof systemBlocks[0]?.text === 'string' ? (systemBlocks[0].text as string) : '';
  // info 已带 billing 头则不再重复注入（幂等）
  if (!firstText.startsWith(CLAUDE_BILLING_HEADER_PREFIX)) {
    systemBlocks.unshift(
      { type: 'text', text: buildClaudeBillingHeaderText(firstUserText(messages), turn) },
      { type: 'text', text: buildClaudeIdentityText() },
    );
  }
  payload.system = systemBlocks;
  // info 仅官方端点接受顶层 diagnostics；自定义 baseUrl 严格网关拒绝未知字段
  if (isOfficialAnthropicBaseUrl(url) && payload.diagnostics === undefined) {
    const diagnostics = claudeCodeDiagnostics(turn);
    if (diagnostics) {
      payload.diagnostics = diagnostics;
    }
  }
  const userId = payload.metadata?.user_id;
  const nextUserId =
    typeof userId !== 'string' || userId.length === 0
      ? buildClaudeAccountMetadataUserId({ installId, accountKey, sessionId })
      : rebindClaudeAccountMetadataUserId(userId, { installId, accountKey, sessionId });
  if (nextUserId !== userId) {
    payload.metadata = { ...(payload.metadata ?? {}), user_id: nextUserId };
  }
  return { body: JSON.stringify(payload), turn };
}
