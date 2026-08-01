import type { JSONContent } from '@tiptap/core';

import { COMPOSER_TOKEN_NODE_NAME } from './tokenNode';
import type { ComposerDraftToken } from './types';

// info Composer Token 标记匹配结果
export interface ComposerTokenMarkerMatch {
  from: number;
  to: number;
  token: ComposerDraftToken;
}

// info Composer Token 标记规则
export interface ComposerTokenMarkerRule {
  // info 规则标识
  id: string;
  // info 匹配模式
  pattern: RegExp;
  // info 解析匹配结果为 Token
  resolve: (match: RegExpMatchArray) => ComposerTokenMarkerMatch | null;
}

// info 已解析的标记（含规则索引）
interface ResolvedComposerTokenMarker extends ComposerTokenMarkerMatch {
  ruleIndex: number;
}

// info 换行匹配模式
const LINE_BREAK_PATTERN = /\r\n?|\n/;

// info 创建 Composer Token 的 JSONContent 节点
export function createComposerTokenContent(token: ComposerDraftToken): JSONContent {
  return {
    type: COMPOSER_TOKEN_NODE_NAME,
    attrs: token,
  };
}

// info 向内容数组中追加纯文本节点（处理换行）
function appendPlainTextContent(content: JSONContent[], text: string): void {
  const lines = text.split(LINE_BREAK_PATTERN);
  lines.forEach((line, index) => {
    if (index > 0) content.push({ type: 'hardBreak' });
    if (line) content.push({ type: 'text', text: line });
  });
}

// info 创建纯文本的 JSONContent 数组
export function createComposerPlainTextContent(text: string): JSONContent[] {
  const content: JSONContent[] = [];
  appendPlainTextContent(content, text);
  return content;
}

// info 收集一行中所有匹配的标记
function collectLineMarkers(line: string, rules: readonly ComposerTokenMarkerRule[]): ResolvedComposerTokenMarker[] {
  const markers: ResolvedComposerTokenMarker[] = [];

  rules.forEach((rule, ruleIndex) => {
    for (const match of line.matchAll(rule.pattern)) {
      const marker = rule.resolve(match);
      if (!marker) continue;
      if (marker.from < 0 || marker.to <= marker.from || marker.to > line.length) continue;
      markers.push({ ...marker, ruleIndex });
    }
  });

  return markers.sort((a, b) => a.from - b.from || a.to - b.to || a.ruleIndex - b.ruleIndex);
}

// info 将一行文本按标记规则分割为 JSONContent 数组
function appendMarkedLineContent(
  content: JSONContent[],
  line: string,
  rules: readonly ComposerTokenMarkerRule[],
): boolean {
  const markers = collectLineMarkers(line, rules);
  if (!markers.length) {
    if (line) content.push({ type: 'text', text: line });
    return false;
  }

  let cursor = 0;
  let hasMarker = false;
  for (const marker of markers) {
    if (marker.from < cursor) continue;

    if (marker.from > cursor) content.push({ type: 'text', text: line.slice(cursor, marker.from) });
    content.push(createComposerTokenContent(marker.token));
    cursor = marker.to;
    hasMarker = true;
  }

  if (cursor < line.length) content.push({ type: 'text', text: line.slice(cursor) });
  return hasMarker;
}

// info 创建带有标记规则的内联内容
export function createComposerTokenMarkerInlineContent(
  text: string,
  rules: readonly ComposerTokenMarkerRule[],
): { content: JSONContent[]; hasToken: boolean } {
  if (!rules.length) return { content: createComposerPlainTextContent(text), hasToken: false };

  let hasToken = false;
  const content = text.split(LINE_BREAK_PATTERN).flatMap<JSONContent>((line, index) => {
    const nodes: JSONContent[] = [];
    if (index > 0) nodes.push({ type: 'hardBreak' });
    if (appendMarkedLineContent(nodes, line, rules)) hasToken = true;
    return nodes;
  });

  return { content, hasToken };
}