/**
 * @提及模糊匹配解析器 Hook
 * 参照Botgroup.chat的ChatInput @触发逻辑 + AutoGen的SelectorGroupChat强制响应
 * 功能：检测@触发 → 模糊匹配角色名/职责 → 替换为标准提及标签
 */
import { useCallback, useMemo } from 'react';
import Pinyin from 'tiny-pinyin';
import { useRoleStore } from '../stores/roleStore';
import type { MentionHighlight, MentionParseResult } from '../types/mention';

/* 模糊匹配候选项 */
interface MentionCandidate {
  /* 角色ID */
  roleId: string;
  /* 角色名称 */
  roleName: string;
  /* 角色图标 */
  avatar: string;
  /* 匹配得分 */
  score: number;
  /* 匹配类型 */
  matchType: 'exact' | 'pinyin' | 'description' | 'capability';
}

/* useMentionParser 返回值 */
interface UseMentionParserReturn {
  /* 模糊匹配角色列表 */
  fuzzyMatchRoles: (query: string) => MentionCandidate[];
  /* 解析消息文本中的@提及，返回高亮片段和提及角色ID */
  parseMentions: (text: string) => MentionParseResult;
  /* 替换文本中的@提及为标准格式 */
  replaceMentions: (text: string) => string;
  /* 当前过滤文本对应的候选项 */
  filteredCandidates: MentionCandidate[];
}

/**
 * 获取中文字符串的拼音首字母
 * 使用项目已有的tiny-pinyin库，覆盖全部中文字符
 * @param text 中文字符串
 * @returns 拼音首字母字符串（小写）
 */
function getPinyinInitials(text: string): string {
  if (!text) return '';
  return Pinyin.convertToPinyin(text, '', true).toLowerCase();
}

/**
 * 获取中文字符串的完整拼音
 * 使用项目已有的tiny-pinyin库
 * @param text 中文字符串
 * @returns 完整拼音字符串（小写）
 */
function getFullPinyin(text: string): string {
  if (!text) return '';
  return Pinyin.convertToPinyin(text, ' ', true).toLowerCase();
}

/**
 * 计算模糊匹配得分
 * 参照Botgroup.chat的ChatInput模糊搜索
 * 使用tiny-pinyin库实现完整中文拼音匹配
 * @param query 查询字符串
 * @param target 目标字符串
 * @returns 匹配得分（0-1，1为完全匹配）
 */
function computeFuzzyScore(query: string, target: string): number {
  if (!query || !target) return 0;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  /* 完全匹配 */
  if (t === q) return 1.0;
  /* 包含匹配 */
  if (t.includes(q)) return 0.8;
  /* 前缀匹配 */
  if (t.startsWith(q)) return 0.9;
  /* 拼音首字母匹配（使用tiny-pinyin覆盖全部中文字符） */
  const pinyinInitials = getPinyinInitials(target);
  if (pinyinInitials.includes(q)) return 0.6;
  if (pinyinInitials.startsWith(q)) return 0.7;
  /* 完整拼音匹配（输入"jiagou"匹配"架构师"） */
  const fullPinyin = getFullPinyin(target);
  if (fullPinyin.includes(q)) return 0.55;
  if (fullPinyin.startsWith(q)) return 0.65;
  /* 字符逐个匹配（宽松模糊） */
  let qi = 0;
  let matched = 0;
  for (const ch of t) {
    if (qi < q.length && ch === q[qi]) {
      matched++;
      qi++;
    }
  }
  if (qi === q.length) return 0.4 + (matched / t.length) * 0.2;
  return 0;
}

/**
 * @提及模糊匹配解析器Hook
 * @param filterText 当前过滤文本
 */
export function useMentionParser(filterText: string): UseMentionParserReturn {
  /* 角色列表 */
  const roles = useRoleStore((s) => s.roles);

  /**
   * 模糊匹配角色列表
   * 参照Botgroup.chat的ChatInput @触发逻辑
   * @param query 查询字符串
   * @returns 匹配的候选项列表（按得分降序）
   */
  const fuzzyMatchRoles = useCallback(
    (query: string): MentionCandidate[] => {
      if (!query) {
        /* 无查询时返回所有角色 */
        return roles.map((r) => ({
          roleId: r.id,
          roleName: r.name,
          avatar: r.icon ?? '🤖',
          score: 0,
          matchType: 'exact' as const,
        }));
      }
      const candidates: MentionCandidate[] = [];
      for (const role of roles) {
        /* 名称精确匹配 */
        const nameScore = computeFuzzyScore(query, role.name);
        if (nameScore > 0) {
          candidates.push({
            roleId: role.id,
            roleName: role.name,
            avatar: role.icon ?? '🤖',
            score: nameScore,
            matchType: nameScore >= 0.9 ? 'exact' : 'pinyin',
          });
          continue;
        }
        /* 描述匹配 */
        const descScore = computeFuzzyScore(query, role.description);
        if (descScore > 0) {
          candidates.push({
            roleId: role.id,
            roleName: role.name,
            avatar: role.icon ?? '🤖',
            score: descScore * 0.7,
            matchType: 'description',
          });
          continue;
        }
        /* 能力标签匹配 */
        const capStr = role.capabilities.join(' ');
        const capScore = computeFuzzyScore(query, capStr);
        if (capScore > 0) {
          candidates.push({
            roleId: role.id,
            roleName: role.name,
            avatar: role.icon ?? '🤖',
            score: capScore * 0.5,
            matchType: 'capability',
          });
        }
      }
      /* 按得分降序排序 */
      candidates.sort((a, b) => b.score - a.score);
      return candidates;
    },
    [roles],
  );

  /**
   * 解析消息文本中的@提及
   * 返回高亮片段列表和被提及的角色ID集合
   * @param text 消息文本
   * @returns 解析结果
   */
  const parseMentions = useCallback(
    (text: string): MentionParseResult => {
      if (!text) return { highlights: [], mentionedRoleIds: [] };
      /* 匹配 @角色名 模式 */
      const mentionRegex = /@(\S+)/g;
      const highlights: MentionHighlight[] = [];
      const mentionedRoleIds: string[] = [];
      let lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = mentionRegex.exec(text)) !== null) {
        const mentionText = match[1];
        /* 在角色列表中查找匹配 */
        const matchedRole = roles.find(
          (r) => r.name === mentionText || r.id === mentionText,
        );
        /* 添加前面的普通文本 */
        if (match.index > lastIndex) {
          highlights.push({
            type: 'text',
            content: text.slice(lastIndex, match.index),
          });
        }
        if (matchedRole) {
          /* 添加提及高亮片段 */
          highlights.push({
            type: 'mention',
            content: `@${matchedRole.name}`,
            roleId: matchedRole.id,
            roleName: matchedRole.name,
          });
          if (!mentionedRoleIds.includes(matchedRole.id)) {
            mentionedRoleIds.push(matchedRole.id);
          }
        } else {
          /* 未匹配到角色，作为普通文本 */
          highlights.push({
            type: 'text',
            content: match[0],
          });
        }
        lastIndex = match.index + match[0].length;
      }
      /* 添加剩余的普通文本 */
      if (lastIndex < text.length) {
        highlights.push({
          type: 'text',
          content: text.slice(lastIndex),
        });
      }
      return { highlights, mentionedRoleIds };
    },
    [roles],
  );

  /**
   * 替换文本中的@提及为标准格式
   * 将 @角色名 替换为 @roleId 格式，确保后端可解析
   * @param text 原始文本
   * @returns 替换后的文本
   */
  const replaceMentions = useCallback(
    (text: string): string => {
      if (!text) return text;
      const mentionRegex = /@(\S+)/g;
      return text.replace(mentionRegex, (fullMatch, mentionText: string) => {
        const matchedRole = roles.find(
          (r) => r.name === mentionText || r.id === mentionText,
        );
        return matchedRole ? `@${matchedRole.id}` : fullMatch;
      });
    },
    [roles],
  );

  /* 当前过滤文本对应的候选项 */
  const filteredCandidates = useMemo(
    () => fuzzyMatchRoles(filterText),
    [fuzzyMatchRoles, filterText],
  );

  return {
    fuzzyMatchRoles,
    parseMentions,
    replaceMentions,
    filteredCandidates,
  };
}
