/**
 * Spotlight 查询意图核心：由查询串确定性推导意图标签与去重查询词。
 * 仅做纯计算，不读取文件、不联网、不调用模型。
 */

import { tokenizeQuery } from './spotlightScoreCore';
import type { SpotlightIntent, SpotlightIntentLabel } from './spotlightTypes';

/** 文件名扩展名匹配 */
const EXTENSION_PATTERN = /\.[a-z0-9]{1,10}$/;

/** 标识符匹配（允许 $ 与 _） */
const IDENTIFIER_PATTERN = /^[a-z_$][a-z0-9_$]*$/i;

/** 查询词去重（保持首次出现顺序） */
function uniqueTokens(tokens: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of tokens) {
    if (!seen.has(token)) {
      seen.add(token);
      unique.push(token);
    }
  }
  return unique;
}

/** 判定单查询词的意图标签 */
function classifyToken(token: string): SpotlightIntentLabel {
  // info 含路径分隔符的直接按路径意图处理
  if (token.includes('/') || token.includes('\\')) {
    return 'path';
  }
  // info 带扩展名的裸词按文件名处理
  if (EXTENSION_PATTERN.test(token)) {
    return 'filename';
  }
  // info 含大写、下划线或 $ 的标识符按符号处理
  if (IDENTIFIER_PATTERN.test(token) && /[A-Z_$]/.test(token)) {
    return 'symbol';
  }
  return 'filename';
}

/**
 * 推导查询意图。
 * @param query 原始查询串
 * @returns 意图标签、去重查询词与多词标记
 */
export function classifySpotlightIntent(query: string): SpotlightIntent {
  const tokens = uniqueTokens(tokenizeQuery(query));
  if (tokens.length === 0) {
    return { label: 'empty', tokens, multiWord: false };
  }
  if (tokens.length > 1) {
    return { label: 'content', tokens, multiWord: true };
  }
  // info 单查询词用原始大小写判定符号意图，展示词仍为归一化结果
  const rawToken = query.trim().split(/\s+/)[0] ?? '';
  return { label: classifyToken(rawToken), tokens, multiWord: false };
}
