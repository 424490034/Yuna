/**
 * 提及文本解析工具
 * 纯函数：解析消息文本中的@提及，生成高亮渲染数据
 * 参照Botgroup.chat的提及解析逻辑 + AutoGen的SelectorGroupChat强制响应
 * 增强功能：模糊匹配、实时过滤、强制响应保障
 */
import type { MentionHighlight, MentionParseResult } from '../types/mention';

/* 角色映射条目 */
interface RoleMapEntry {
  /* 角色ID */
  id: string;
  /* 角色名称 */
  name: string;
}

/* 角色完整信息（用于模糊匹配） */
export interface RoleForMention {
  /* 角色ID */
  roleId: string;
  /* 角色名称 */
  roleName: string;
  /* 角色职责描述 */
  role: string;
  /* Agent ID（已绑定时） */
  agentId: string | null;
}

/* 提及正则：匹配@后跟非空白非@字符 */
const MENTION_REGEX = /@([^\s@]+)/g;

/**
 * 解析消息文本中的@提及，生成高亮片段
 * @param text 原始消息文本
 * @param roleMap 角色名称到角色信息的映射
 * @returns 提及解析结果，包含高亮片段和被提及的角色ID列表
 */
export function parseMentionText(
  text: string,
  roleMap: Map<string, RoleMapEntry>,
): MentionParseResult {
  const highlights: MentionHighlight[] = [];
  const mentionedRoleIds: string[] = [];
  const seen = new Set<string>();

  let lastIndex = 0;
  /* 重置正则lastIndex */
  MENTION_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MENTION_REGEX.exec(text)) !== null) {
    const fullMatch = match[0];
    const roleName = match[1];

    /* 添加匹配前的普通文本 */
    if (match.index > lastIndex) {
      highlights.push({
        type: 'text',
        content: text.slice(lastIndex, match.index),
      });
    }

    /* 查找角色 */
    const role = roleMap.get(roleName);
    if (role && !seen.has(role.id)) {
      seen.add(role.id);
      mentionedRoleIds.push(role.id);
      highlights.push({
        type: 'mention',
        content: fullMatch,
        roleId: role.id,
        roleName: role.name,
      });
    } else {
      /* 未匹配角色，作为普通文本 */
      highlights.push({ type: 'text', content: fullMatch });
    }

    lastIndex = match.index + fullMatch.length;
  }

  /* 添加剩余文本 */
  if (lastIndex < text.length) {
    highlights.push({ type: 'text', content: text.slice(lastIndex) });
  }

  /* 如果没有匹配任何内容，返回整个文本作为普通文本 */
  if (highlights.length === 0) {
    highlights.push({ type: 'text', content: text });
  }

  return { highlights, mentionedRoleIds };
}

/**
 * 从角色列表构建角色名称映射
 * @param roles 角色配置列表
 * @returns 角色名称到角色信息的Map
 */
export function buildRoleMap(
  roles: Array<{ roleId: string; roleName: string }>,
): Map<string, RoleMapEntry> {
  const map = new Map<string, RoleMapEntry>();
  for (const role of roles) {
    map.set(role.roleName, { id: role.roleId, name: role.roleName });
  }
  return map;
}

/**
 * 从消息文本中提取所有@提及的角色名称
 * @param text 消息文本
 * @returns 被提及的角色名称列表（去重）
 */
export function extractMentionNames(text: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();

  MENTION_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MENTION_REGEX.exec(text)) !== null) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }

  return names;
}

/**
 * 模糊匹配提及解析器
 * 参照Botgroup.chat的ChatInput @触发逻辑
 * 检测当前光标位置是否在@提及输入中，并返回匹配的角色列表
 * @param text 输入框文本
 * @param cursorPos 光标位置
 * @param roles 可用角色列表
 * @returns 模糊匹配结果
 */
export function useMentionFuzzyMatch(
  text: string,
  cursorPos: number,
  roles: RoleForMention[],
): {
  /* 是否在@提及输入中 */
  isInMention: boolean;
  /* @符号起始位置 */
  mentionStart: number;
  /* 过滤文本 */
  filterText: string;
  /* 匹配的角色列表 */
  matchedRoles: RoleForMention[];
} {
  /* 查找光标前最后一个@符号 */
  const lastAtIndex = text.lastIndexOf('@', cursorPos - 1);

  /* 判断是否在@提及输入中 */
  if (lastAtIndex < 0 || lastAtIndex >= cursorPos) {
    return { isInMention: false, mentionStart: -1, filterText: '', matchedRoles: [] };
  }

  /* 提取@和光标之间的文本 */
  const filterText = text.slice(lastAtIndex + 1, cursorPos);

  /* 如果filterText中包含空格，说明@提及已结束 */
  if (filterText.includes(' ')) {
    return { isInMention: false, mentionStart: -1, filterText: '', matchedRoles: [] };
  }

  /* 模糊匹配角色列表（参照Botgroup.chat） */
  const lowerFilter = filterText.toLowerCase();
  const matchedRoles = roles.filter((r) => {
    const nameMatch = r.roleName.toLowerCase().includes(lowerFilter);
    const roleMatch = r.role.toLowerCase().includes(lowerFilter);
    return nameMatch || roleMatch;
  });

  return {
    isInMention: true,
    mentionStart: lastAtIndex,
    filterText,
    matchedRoles,
  };
}

/**
 * 替换@提及文本为标准格式
 * 参照Botgroup.chat的handleMentionSelect
 * @param text 原始文本
 * @param mentionStart @符号起始位置
 * @param selectedRole 选中的角色
 * @returns 替换后的文本和新光标位置
 */
export function replaceMentionText(
  text: string,
  mentionStart: number,
  selectedRole: RoleForMention,
): { newText: string; newCursorPos: number } {
  /* 找到@后第一个空格或文本末尾 */
  const afterAt = text.slice(mentionStart + 1);
  const spaceIndex = afterAt.indexOf(' ');
  const mentionEnd = spaceIndex >= 0
    ? mentionStart + 1 + spaceIndex
    : text.length;

  /* 替换@xxx为@RoleName + 空格 */
  const before = text.slice(0, mentionStart);
  const after = text.slice(mentionEnd);
  const replacement = `@${selectedRole.roleName} `;
  const newText = before + replacement + after;
  const newCursorPos = mentionStart + replacement.length;

  return { newText, newCursorPos };
}

/**
 * 解析消息中被提及的Agent ID列表
 * 参照AutoGen的SelectorGroupChat：被提及的Agent必须响应
 * @param text 消息文本
 * @param roles 可用角色列表
 * @returns 被提及的Agent ID列表（去重，仅含已绑定Agent的角色）
 */
export function resolveMentionedAgentIds(
  text: string,
  roles: RoleForMention[],
): string[] {
  const mentionNames = extractMentionNames(text);
  const roleMap = new Map<string, RoleForMention>();
  for (const role of roles) {
    roleMap.set(role.roleName, role);
  }

  const agentIds: string[] = [];
  const seen = new Set<string>();

  for (const name of mentionNames) {
    const role = roleMap.get(name);
    if (role && role.agentId && !seen.has(role.agentId)) {
      seen.add(role.agentId);
      agentIds.push(role.agentId);
    }
  }

  return agentIds;
}
