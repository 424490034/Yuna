// info Chat Composer 草稿缓存管理
// info 提供聊天输入框草稿的读写缓存功能
// info 基于 Cherry Studio chatDraftCache.ts 设计迁移

import { Storage } from '../../../../../../../../utils/storage';
import type { ComposerSerializedToken } from '../../types';

// info 草稿缓存 TTL（24 小时）
const DRAFT_CACHE_TTL = 24 * 60 * 60 * 1000;

// info 输入框草稿缓存 Key
export const INPUTBAR_DRAFT_CACHE_KEY = 'inputbar-draft';

// info Composer 附件接口
export interface ComposerAttachment {
  // info 附件唯一标识
  id?: string;
  // info 文件 Token 来源 ID
  fileTokenSourceId: string;
  // info 文件名
  name: string;
  // info 原始文件名
  origin_name: string;
  // info 文件路径
  path?: string;
  // info 文件大小
  size: number;
  // info 文件扩展名
  ext: string;
  // info 文件类型
  type: string;
}

// info 聊天 Composer 草稿缓存
export interface ChatComposerDraftCache {
  // info 草稿文本
  text: string;
  // info 序列化 Token 列表
  tokens: ComposerSerializedToken[];
  // info 附件列表
  files: ComposerAttachment[];
}

// info 空草稿缓存
const EMPTY_DRAFT_CACHE: ChatComposerDraftCache = { text: '', tokens: [], files: [] };

// info 检查值是否为 Record 类型
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 从草稿中移除知识库 Token
// info 知识库选择范围限定在（话题 + 助手），切换时重置，因此知识库 Token 不应跟随此缓存
// info Token 折叠进文本的句子也会被移除，避免恢复时出现无 chip 的声明文本
function getCacheableDraft(
  text: string,
  tokens: readonly ComposerSerializedToken[],
): { text: string; tokens: ComposerSerializedToken[] } {
  // info 过滤掉知识库 Token
  const knowledgeTokens = tokens.filter((token) => token.kind === 'knowledge');
  if (knowledgeTokens.length === 0) {
    return { text, tokens: [...tokens] };
  }

  // info 构建移除区间（按 offset 排序，合并重叠区间）
  const cuts: Array<{ start: number; end: number }> = [];
  knowledgeTokens
    .map((token) => {
      const start = Math.min(text.length, Math.max(0, token.textOffset));
      const promptText = token.promptText ?? '';
      if (!promptText || !text.startsWith(promptText, start)) return { start, end: start };
      const end = start + promptText.length;
      return { start, end: text[end] === ' ' ? end + 1 : end };
    })
    .filter((cut) => cut.end > cut.start)
    .sort((first, second) => first.start - second.start)
    .forEach((cut) => {
      const previous = cuts.at(-1);
      if (previous && cut.start <= previous.end) {
        previous.end = Math.max(previous.end, cut.end);
      } else {
        cuts.push({ ...cut });
      }
    });

  // info 移除文本中被裁剪的部分
  let resultText = '';
  let cursor = 0;
  cuts.forEach((cut) => {
    resultText += text.slice(cursor, cut.start);
    cursor = cut.end;
  });
  resultText += text.slice(cursor);

  // info 重新计算偏移量
  const rebase = (offset: number): number => {
    let removed = 0;
    for (const cut of cuts) {
      if (cut.start >= offset) break;
      removed += Math.min(offset, cut.end) - cut.start;
    }
    return offset - removed;
  };

  // info 过滤掉知识库 Token 并重新计算索引和偏移
  const resultTokens = tokens
    .filter((token) => token.kind !== 'knowledge')
    .map((token, index) => ({ ...token, index, textOffset: rebase(Math.max(0, token.textOffset)) }));

  return { text: resultText, tokens: resultTokens };
}

// info 读取聊天草稿缓存
// info 从 Storage 中读取缓存的草稿数据，并过滤掉知识库 Token
export function readChatDraftCache(): ChatComposerDraftCache {
  const cached = Storage.get<{ value: ChatComposerDraftCache; expiresAt?: number } | string>(
    INPUTBAR_DRAFT_CACHE_KEY,
  );
  if (!cached) return EMPTY_DRAFT_CACHE;

  // info 兼容旧版字符串格式
  if (typeof cached === 'string') return { text: cached, tokens: [], files: [] };

  // info 检查 TTL 过期
  if (cached.expiresAt && Date.now() > cached.expiresAt) {
    Storage.remove(INPUTBAR_DRAFT_CACHE_KEY);
    return EMPTY_DRAFT_CACHE;
  }

  const value = cached.value;
  if (!isRecord(value) || typeof value.text !== 'string' || !Array.isArray(value.tokens)) {
    return EMPTY_DRAFT_CACHE;
  }

  const draft = getCacheableDraft(value.text, value.tokens);
  return {
    ...draft,
    files: Array.isArray(value.files) ? value.files : [],
  };
}

// info 写入聊天草稿缓存
// info 将当前草稿文本、Token 和文件列表写入 Storage，并设置 TTL
export function writeChatDraftCache(
  text: string,
  tokens: readonly ComposerSerializedToken[],
  files: readonly ComposerAttachment[],
): void {
  const draft = getCacheableDraft(text, tokens);
  Storage.set(INPUTBAR_DRAFT_CACHE_KEY, {
    value: {
      ...draft,
      files: [...files],
    },
    expiresAt: Date.now() + DRAFT_CACHE_TTL,
  });
}