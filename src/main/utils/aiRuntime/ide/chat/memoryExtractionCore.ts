/**
 * memoryExtractionCore — 会话记忆抽取源纯核心（洋葱圈 Core 层）：
 * 抽取源裁剪：assistant 消息先展开为可读轨迹（structuredAssistantCore 的可读视图），
 * 再按预算从最新向前收取（clipText 语义），
 * 防止序列化 JSON 噪声挤占抽取源字符预算、导致模型无法提取记忆。
 * 抽取源与记忆候选文本统一过凭据脱敏闸（redactMemoryCandidateText）：
 * provider 可见内容与落库产物中的凭据恒为稳定占位，凭证原文不进模型不落库。
 */

import { findCredentials } from '../../core/credentialPatternsCore';
import { redactSecrets, type SecretEntry } from './secretsRedactCore';
import { flattenStructuredAssistantText } from './structuredAssistantCore';

/** 抽取源容量常量（≤12 条 / 16000 字符） */
export const MEMORY_SOURCE_MAX_MESSAGES = 12;
export const MEMORY_SOURCE_MAX_CHARS = 16_000;

/** 抽取源消息（自基线起的非系统消息，调用方传入落库原文） */
export type MemorySourceMessage = {
  role: 'user' | 'assistant';
  content: string;
};

/**
 * 记忆候选文本凭据脱敏：凭据形态命中转为稳定命名占位（同原文恒同占位，跨轮一致）。
 * 抽取源（抽取模型的 provider 可见输入）与落库产物共用本闸门。
 */
export function redactMemoryCandidateText(text: string): string {
  const hits = findCredentials(text);
  if (hits.length === 0) {
    return text;
  }
  // info 形态名作占位命名（GitHubToken 等）：同一形态恒定映射，跨轮占位稳定
  const entries: SecretEntry[] = hits.map((hit) => ({ name: hit.name, value: hit.value }));
  return redactSecrets(text, entries).text;
}

/**
 * 抽取源裁剪纯函数：assistant 消息先展开为可读轨迹，凭据脱敏后再按字符预算从最新向前收取；
 * 超长消息超过剩余预算时截断保留前段而非整条丢弃，避免 JSON/工具噪声挤掉全部历史
 */
export function collectBaselineMemoryMessages(
  messages: MemorySourceMessage[],
  maxChars: number = MEMORY_SOURCE_MAX_CHARS,
  maxMessages: number = MEMORY_SOURCE_MAX_MESSAGES,
): MemorySourceMessage[] {
  // info assistant 统一展开（结构化 JSON → 可读轨迹）；user 消息本身为纯文本原样保留；
  // info 展开后先过凭据脱敏闸再入预算：抽取源为 provider 可见内容，原文不得进入抽取模型
  const expanded = messages.map((m) => ({
    role: m.role,
    content: redactMemoryCandidateText(
      m.role === 'assistant'
        ? flattenStructuredAssistantText(m.content)
        : m.content,
    ),
  }));
  const recent = expanded.slice(-maxMessages);
  const picked: MemorySourceMessage[] = [];
  let total = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const msg = recent[i];
    if (!msg) {
      continue;
    }
    const remaining = maxChars - total;
    if (remaining <= 0) {
      break;
    }
    // 超出剩余预算的消息截断保留前段（保留开头信息密度更高的部分）
    const content =
      msg.content.length > remaining
        ? `${msg.content.slice(0, remaining)}…（已截断）`
        : msg.content;
    total += content.length;
    picked.unshift({ role: msg.role, content });
  }
  return picked;
}

/**
 * 计算记忆抽取源基线：取已抽取基线与 fork 记忆保留起点中的较大者，并按消息总数收敛。
 * fork 会话据此跳过复制自父会话的 transcript；旧 fork/边界异常时 retentionStart=0 保持原基线。
 *
 * @param input 已抽取基线、fork 保留起点与消息总数
 * @returns 抽取源起始下标（不小于 0，不超过消息总数）
 */
export function resolveMemorySourceBaseline(input: {
  // info 已抽取基线（memoryState.extractedAt）
  extractedAt: number;
  // info fork 记忆保留起点（0=不裁剪）
  retentionStart: number;
  // info 当前抽取源消息总数
  totalMessages: number;
}): number {
  const total = Number.isFinite(input.totalMessages)
    ? Math.max(0, Math.trunc(input.totalMessages))
    : 0;
  const extracted = Number.isFinite(input.extractedAt)
    ? Math.max(0, Math.trunc(input.extractedAt))
    : 0;
  const retention = Number.isFinite(input.retentionStart)
    ? Math.max(0, Math.trunc(input.retentionStart))
    : 0;
  return Math.min(Math.max(extracted, retention), total);
}

/** 抽取尝试结局（success=有写入或遗忘 empty=模型判定无可记 failed=调用/落库异常） */
export type MemoryExtractionOutcome = 'success' | 'empty' | 'failed';

/**
 * 结局判定纯函数：成功（写入或遗忘任一发生）与空产出都视为「调用成功」，
 */
export function resolveMemoryExtractionOutcome(result: {
  writtenCount: number;
  forgetCount: number;
}): MemoryExtractionOutcome {
  return result.writtenCount > 0 || result.forgetCount > 0
    ? 'success'
    : 'empty';
}

/**
 * 基线推进决策纯函数（失败重抽语义）：
 * 成功与空产出推进基线；failed 不推进——失败区间留在基线之上，下轮判定自动重抽
 */
export function shouldAdvanceMemoryExtractionBaseline(
  outcome: MemoryExtractionOutcome,
): boolean {
  return outcome !== 'failed';
}
