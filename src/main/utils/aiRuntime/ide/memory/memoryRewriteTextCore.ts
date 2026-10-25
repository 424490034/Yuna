/**
 * 记忆 LLM 重写文本层：提示词、输出解析与规则降级合并
 *
 * 口径：
 * - 冲突以较新文件的记录为准，不冲突事实全部保留；
 * - LLM 输出经严格校验，失败时退化为确定性合并并受行数/字符上限约束。
 */

import {
  REWRITE_MAX_CHARS,
  REWRITE_MAX_LINES,
  type MemoryRewriteGroup,
  type MemoryRewriteOptions,
} from './memoryRewriteCore';

/** 重写后的记忆条目 */
export interface MemoryRewriteNote {
  /** 标题 */
  title: string;
  /** 描述 */
  description: string;
  /** 记忆类型 */
  type: string;
  /** 正文 */
  content: string;
}

/** 重写提示词 */
export interface MemoryRewritePrompt {
  /** 系统提示 */
  system: string;
  /** 用户提示 */
  prompt: string;
}

/**
 * 构建 LLM 重写提示词
 *
 * @param group 重写候选组
 * @param options 重写选项
 * @returns 系统与用户提示
 */
export function buildMemoryRewritePrompt(
  group: MemoryRewriteGroup,
  options: MemoryRewriteOptions = {},
): MemoryRewritePrompt {
  const maxLines = options.maxLines ?? REWRITE_MAX_LINES;
  const maxChars = options.maxChars ?? REWRITE_MAX_CHARS;
  const system = [
    '你是记忆巩固器。把同一主题的多条记忆重写为一条完整记忆。',
    '冲突裁决：同一事实出现不同结论时，以 updated 较新的记录为准，只保留最新结论。',
    '不冲突的事实、名称、数字、路径、命令必须全部保留；禁止编造或推断未出现的信息。',
    '合并重复表述，正文按主题分组，避免流水账。',
    `正文不超过 ${maxLines} 行、${maxChars} 字符。`,
    '只输出一个 JSON 对象：{"title": string, "description": string, "type": string, "content": string}，禁止输出其他文本。',
  ].join('\n');
  const sections = group.members.map((member) => {
    const updated = new Date(member.mtimeMs).toISOString();
    const body = member.body.slice(0, 3000);
    return [
      `### 文件 ${member.filename}`,
      `updated: ${updated}｜type: ${member.type ?? 'project'}｜trust: ${member.trustTier}/${member.veracity}`,
      body,
    ].join('\n');
  });
  return {
    system,
    prompt: `请巩固以下 ${group.members.length} 条记忆：\n\n${sections.join('\n\n')}`,
  };
}

/** 去掉代码块包裹并解析 JSON 对象 */
function parseJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed: unknown = JSON.parse(cleaned);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * 解析 LLM 重写输出（严格校验标题与正文）
 *
 * @param text 模型输出
 * @returns 合法条目；非法返回 null
 */
export function parseMemoryRewriteResponse(text: string): MemoryRewriteNote | null {
  const record = parseJsonObject(text);
  if (!record) {
    return null;
  }
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const content = typeof record.content === 'string' ? record.content.trim() : '';
  if (!title || !content) {
    return null;
  }
  const description =
    typeof record.description === 'string' ? record.description.trim() : '';
  const type = typeof record.type === 'string' && record.type.trim() ? record.type.trim() : 'project';
  return {
    title,
    description,
    type,
    content: content.slice(0, REWRITE_MAX_CHARS),
  };
}

/** 提取冲突键（`键: 值` 形式的行以最新写入为准） */
function conflictKeyOf(line: string): string | null {
  const matched = /^([^:：\s][^:：]{0,40})[:：]\s*\S/.exec(line);
  const key = matched?.[1]?.trim().toLowerCase() ?? '';
  if (!key || /^https?$/.test(key)) {
    return null;
  }
  return key;
}

/**
 * 规则降级合并正文：最新文件优先，同键冲突只保留最新值，其余行去重
 *
 * @param group 重写候选组
 * @param options 重写选项
 * @returns 合并正文（受行数与字符上限约束）
 */
export function mergeMemoryBodiesFallback(
  group: MemoryRewriteGroup,
  options: MemoryRewriteOptions = {},
): string {
  const maxLines = options.maxLines ?? REWRITE_MAX_LINES;
  const maxChars = options.maxChars ?? REWRITE_MAX_CHARS;
  const ordered = group.members.slice().sort((left, right) => right.mtimeMs - left.mtimeMs);
  const seenLines = new Set<string>();
  const seenKeys = new Set<string>();
  const lines: string[] = [];
  for (const member of ordered) {
    for (const raw of member.body.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) {
        continue;
      }
      const key = conflictKeyOf(line);
      if (key) {
        if (seenKeys.has(key)) {
          continue;
        }
        seenKeys.add(key);
      } else if (seenLines.has(line)) {
        continue;
      }
      seenLines.add(line);
      lines.push(line);
      if (lines.length >= maxLines) {
        break;
      }
    }
    if (lines.length >= maxLines) {
      break;
    }
  }
  return lines.join('\n').slice(0, maxChars);
}

/**
 * 强制约束重写条目正文（行数与字符上限，防止模型超出预算）
 *
 * @param note 重写条目
 * @param options 重写选项
 * @returns 裁剪后的条目
 */
export function capMemoryRewriteNote(
  note: MemoryRewriteNote,
  options: MemoryRewriteOptions = {},
): MemoryRewriteNote {
  const maxLines = options.maxLines ?? REWRITE_MAX_LINES;
  const maxChars = options.maxChars ?? REWRITE_MAX_CHARS;
  const content = note.content
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .slice(0, maxLines)
    .join('\n')
    .slice(0, maxChars);
  return { ...note, content };
}

/**
 * 构建规则降级条目（元信息取组内最新文件）
 *
 * @param group 重写候选组
 * @param options 重写选项
 * @returns 降级条目
 */
export function buildFallbackMemoryNote(
  group: MemoryRewriteGroup,
  options: MemoryRewriteOptions = {},
): MemoryRewriteNote {
  const title = group.target.title?.trim() || group.target.filename.replace(/\.md$/i, '');
  return {
    title,
    description: group.target.description?.trim() ?? '',
    type: group.target.type?.trim() || 'project',
    content: mergeMemoryBodiesFallback(group, options),
  };
}
