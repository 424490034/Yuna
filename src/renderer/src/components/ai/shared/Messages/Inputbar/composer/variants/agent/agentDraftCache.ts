// info Agent 草稿缓存管理
// info 提供 Agent 会话草稿的读写、Token 过滤和缓存键生成

import type { ComposerSerializedToken } from '../../types';

import type { ComposerSerializedDraft } from '../../types';
import { Storage } from '../../../../../../../../utils/storage';

// info 生成 Agent 草稿缓存键
export const getAgentDraftCacheKey = (agentId: string, sessionId: string): string =>
  `agent-session-draft-${agentId}-${sessionId}`;

// info Agent 草稿缓存接口
export interface AgentComposerDraftCache {
  // info 草稿文本
  text: string;
  // info 草稿 Token 列表
  tokens: ComposerSerializedToken[];
}

// info 本地技能类型
interface LocalSkill {
  name: string;
  description?: string;
  filename: string;
}

// info 判断值是否为 Record 类型
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 判断值是否为 LocalSkill
function isLocalSkill(value: unknown): value is LocalSkill {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.filename === 'string' &&
    (value.description === undefined || typeof value.description === 'string')
  );
}

// info 从 Token ID 中提取技能文件名
function getSkillFilenameFromToken(token: ComposerSerializedToken): string {
  return token.id.startsWith('skill:') ? token.id.slice('skill:'.length) : token.label;
}

// info 从缓存的 Token 中恢复技能信息
export function getSkillFromCachedToken(token: ComposerSerializedToken): LocalSkill {
  if (isLocalSkill(token.payload)) {
    return token.payload;
  }

  return {
    name: token.label,
    ...(token.description && { description: token.description }),
    filename: getSkillFilenameFromToken(token),
  };
}

// info 获取缓存的技能 Token 列表
export function getCachedSkillTokens(tokens: readonly ComposerSerializedToken[]): ComposerSerializedToken[] {
  return tokens.filter((token) => token.kind === 'skill');
}

// info 输入 Token 种类集合
const INPUT_TOKEN_KINDS = new Set([
  'file', 'model', 'knowledge', 'promptVariable',
  'quote', 'folder', 'skill', 'agent', 'link', 'reference',
]);

// info 判断是否为输入 Token 种类
function isComposerInputTokenKind(kind: string): boolean {
  return INPUT_TOKEN_KINDS.has(kind);
}

// info 获取 Agent 草稿中保留的 Token（排除文件类型，只保留输入 Token）
export function getAgentDraftTokens(tokens: readonly ComposerSerializedToken[]): ComposerSerializedToken[] {
  return tokens.filter(
    (token) => token.kind !== 'file' && isComposerInputTokenKind(token.kind),
  );
}

// info 从草稿中排除指定类型的 Token
function excludeComposerDraftTokens(
  draft: ComposerSerializedDraft,
  predicate: (token: ComposerSerializedToken) => boolean,
): ComposerSerializedDraft {
  return {
    text: draft.text,
    tokens: draft.tokens.filter((token) => !predicate(token)),
  };
}

// info 获取可缓存的 Agent 草稿（去掉知识库 Token，因为知识库选择是会话级别的）
function getCacheableAgentDraft(draft: ComposerSerializedDraft): AgentComposerDraftCache {
  const withoutKnowledge = excludeComposerDraftTokens(draft, (token) => token.kind === 'knowledge');
  return {
    text: withoutKnowledge.text,
    tokens: getAgentDraftTokens(withoutKnowledge.tokens),
  };
}

// info 读取 Agent 草稿缓存
export function readAgentDraftCache(cacheKey: string): AgentComposerDraftCache {
  const cached = Storage.get<AgentComposerDraftCache | string>(cacheKey);
  if (typeof cached === 'string') {
    return { text: cached, tokens: [] };
  }
  if (!isRecord(cached) || typeof cached.text !== 'string' || !Array.isArray(cached.tokens)) {
    return { text: '', tokens: [] };
  }

  return getCacheableAgentDraft({ text: cached.text, tokens: cached.tokens });
}

// info 写入 Agent 草稿缓存
export function writeAgentDraftCache(
  cacheKey: string,
  cache: AgentComposerDraftCache,
): void {
  const cacheableDraft = getCacheableAgentDraft({
    text: cache.text,
    tokens: [...cache.tokens],
  });
  Storage.set<AgentComposerDraftCache>(cacheKey, cacheableDraft);
  // info 注意：Storage 当前不支持 TTL，缓存将由 Storage 的默认行为管理
  // info 未来可扩展 TTL 支持
}