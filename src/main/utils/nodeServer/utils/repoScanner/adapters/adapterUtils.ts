/**
 * 适配器共享工具函数
 * 提取各适配器共用的解析辅助方法
 */
import type { ScannedAgentFile, ParsedAgentDefinition } from '../types';

/**
 * 转义正则表达式特殊字符
 * 防止用户可控字符串拼入正则时导致匹配异常
 */
export function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 从对象中提取字符串字段
 */
export function extractStr(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  if (typeof value === 'string') {
    return value;
  }
  return '';
}

/**
 * 从对象中提取字符串数组字段
 */
export function extractStrArray(data: Record<string, unknown>, key: string): string[] {
  const value = data[key];
  if (Array.isArray(value)) {
    return value.filter((v): v is string => typeof v === 'string');
  }
  return [];
}

/**
 * 从Markdown内容中提取第一个H1标题
 */
export function extractH1Title(content: string): string | null {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : null;
}

/**
 * 从YAML文本中提取指定字段的值
 * 支持带引号和不带引号的值，正确处理行内注释
 */
export function extractYamlField(yamlText: string, fieldName: string): string | null {
  if (!yamlText) {
    return null;
  }
  const regex = new RegExp(`^${escapeRegExp(fieldName)}:\\s*(.+)$`, 'm');
  const match = yamlText.match(regex);
  if (!match) {
    return null;
  }
  let value = match[1].trim();
  /* 去除行内注释（# 后的内容，但不在引号内的） */
  const commentIdx = findCommentIndex(value);
  if (commentIdx >= 0) {
    value = value.slice(0, commentIdx).trim();
  }
  /* 去除引号 */
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  return value || null;
}

/**
 * 查找YAML值中行内注释的位置（排除引号内的#）
 */
function findCommentIndex(value: string): number {
  let inSingleQuote = false;
  let inDoubleQuote = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
    } else if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
    } else if (ch === '#' && !inSingleQuote && !inDoubleQuote) {
      return i;
    }
  }
  return -1;
}

/**
 * 基础正则提取降级方案
 * gray-matter解析失败时使用
 */
export function parseWithBasicRegex(
  file: ScannedAgentFile,
  content: string,
  category: string | null,
): ParsedAgentDefinition | null {
  const frontmatterMatch = content.match(/^---\s*\n([\s\S]*?)\n---/);
  const frontmatterText = frontmatterMatch ? frontmatterMatch[1] : '';
  const bodyContent = frontmatterMatch ? content.slice(frontmatterMatch[0].length).trim() : content;

  const name = extractYamlField(frontmatterText, 'name') || extractH1Title(bodyContent) || file.fileName;
  const description = extractYamlField(frontmatterText, 'description') || '';
  const role = extractYamlField(frontmatterText, 'role') || `你是一位${name}`;
  const goal = extractYamlField(frontmatterText, 'goal') || '完成分配的任务';
  const backstory = extractYamlField(frontmatterText, 'backstory') || bodyContent || `一位专业的${name}`;

  if (!name.trim()) {
    return null;
  }

  return {
    sourcePath: file.relativePath,
    sourceFileName: file.fileName,
    name: name.trim(),
    description: description.trim(),
    role: role.trim(),
    goal: goal.trim(),
    backstory: backstory.trim(),
    capabilities: [],
    triggerKeywords: [],
    promptContent: bodyContent,
    category,
    icon: extractYamlField(frontmatterText, 'icon') || null,
    frontmatter: null,
  };
}
