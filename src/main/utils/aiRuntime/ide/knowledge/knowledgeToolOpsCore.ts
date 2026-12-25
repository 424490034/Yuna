/**
 * knowledgeToolOpsCore — knowledge 内部操作纯函数/参数解析辅助
 *
 * 负责字符串/整数参数校验、知识库引用解析、目录树构建、grep 匹配、分页读取等纯逻辑。
 */
import type { AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';

// info 目录树节点
export interface KnowledgeTreeItem {
  name: string;
  type: 'directory' | 'item';
  path?: string;
  status?: string;
  chunkCount?: number;
  itemId?: string;
  children?: KnowledgeTreeItem[];
}

/**
 * 读取必填字符串参数并校验长度
 * @param args 参数对象
 * @param name 参数名
 * @param min 最小长度
 * @param max 最大长度
 * @returns 去除首尾空白后的字符串
 */
export function readStringArg(
  args: Record<string, unknown>,
  name: string,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
): string {
  const raw = args[name];
  if (typeof raw !== 'string') {
    throw new Error(`参数 ${name} 必须是字符串`);
  }
  const value = raw.trim();
  if (value.length < min) {
    throw new Error(`参数 ${name} 不能为空`);
  }
  if (value.length > max) {
    throw new Error(`参数 ${name} 长度不能超过 ${max}`);
  }
  return value;
}

/**
 * 读取可选字符串参数
 * @param args 参数对象
 * @param name 参数名
 * @param max 最大长度
 * @returns 字符串或 undefined
 */
export function readOptionalStringArg(
  args: Record<string, unknown>,
  name: string,
  max = Number.MAX_SAFE_INTEGER,
): string | undefined {
  if (args[name] === undefined || args[name] === null) {
    return undefined;
  }
  return readStringArg(args, name, 1, max);
}

/**
 * 读取可选整数参数并校验范围
 * @param args 参数对象
 * @param name 参数名
 * @param min 最小值
 * @param max 最大值
 * @param fallback 缺省值
 * @returns 整数
 */
export function readOptionalIntArg(
  args: Record<string, unknown>,
  name: string,
  min: number,
  max: number,
  fallback: number,
): number {
  const raw = args[name];
  if (raw === undefined || raw === null) {
    return fallback;
  }
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    throw new Error(`参数 ${name} 必须是整数`);
  }
  if (raw < min || raw > max) {
    throw new Error(`参数 ${name} 必须在 ${min}–${max} 之间`);
  }
  return raw;
}

/**
 * 读取可选布尔参数
 * @param args 参数对象
 * @param name 参数名
 * @param fallback 缺省值
 * @returns 布尔值
 */
export function readOptionalBoolArg(
  args: Record<string, unknown>,
  name: string,
  fallback: boolean,
): boolean {
  const raw = args[name];
  if (raw === undefined || raw === null) {
    return fallback;
  }
  if (typeof raw !== 'boolean') {
    throw new Error(`参数 ${name} 必须是布尔值`);
  }
  return raw;
}

/**
 * 解析知识库引用参数（ID 或名称）
 * @param args 参数对象
 * @param name 参数名（默认 base）
 * @returns 去除首尾空白后的引用字符串
 */
export function parseBaseRef(args: Record<string, unknown>, name = 'base'): string {
  const raw = args[name];
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) {
    return String(raw);
  }
  if (typeof raw === 'string') {
    const value = raw.trim();
    if (value.length >= 1 && value.length <= 200) {
      return value;
    }
  }
  throw new Error(`参数 ${name} 必须是已挂载知识库的 ID 或名称`);
}

/**
 * 编译文本匹配器（支持正则/区分大小写）
 * @param pattern 匹配模式
 * @param isRegex 是否正则
 * @param caseSensitive 是否区分大小写
 * @returns 匹配函数
 */
export function compileTextMatcher(
  pattern: string,
  isRegex: boolean,
  caseSensitive: boolean,
): (text: string) => boolean {
  if (!isRegex) {
    const needle = caseSensitive ? pattern : pattern.toLowerCase();
    return (text: string) => (caseSensitive ? text : text.toLowerCase()).includes(needle);
  }
  // info 正则模式编译失败直接抛出中文错误
  let regex: RegExp;
  try {
    regex = new RegExp(pattern, caseSensitive ? '' : 'i');
  } catch (error) {
    throw new Error(`无效的正则表达式: "${pattern}"，${error instanceof Error ? error.message : String(error)}`);
  }
  return (text: string) => regex.test(text);
}

/**
 * 由知识项构建目录树（按 path 分段）
 * @param items 知识项列表
 * @returns 根层节点数组
 */
export function buildKnowledgeTree(items: AIKnowledgeItem[]): KnowledgeTreeItem[] {
  // info 虚拟根节点简化递归构建
  const root: KnowledgeTreeItem = { name: 'root', type: 'directory', children: [] };
  for (const item of items) {
    const segments = item.path.split('/').filter(Boolean);
    let current = root;
    for (let index = 0; index < segments.length; index += 1) {
      const segment = segments[index] as string;
      const isLast = index === segments.length - 1;
      if (isLast) {
        current.children?.push({
          name: segment,
          type: 'item',
          path: item.path,
          status: item.status,
          chunkCount: item.chunkCount,
          itemId: item.id,
        });
      } else {
        let dirNode = current.children?.find(
          (child) => child.type === 'directory' && child.name === segment,
        );
        if (!dirNode) {
          dirNode = { name: segment, type: 'directory', children: [] };
          current.children?.push(dirNode);
        }
        current = dirNode;
      }
    }
  }
  return root.children ?? [];
}

// info 单页最大字符数（约 8000 字）
export const KNOWLEDGE_READ_CHARS_PER_PAGE = 8000;

/**
 * 知识项正文分页（可选关键词按行过滤）
 * @param fullContent 完整正文
 * @param page 页码（从 1 开始）
 * @param keyword 可选关键词
 * @returns 分页结果
 */
export function paginateKnowledgeContent(
  fullContent: string,
  page: number,
  keyword?: string,
): { content: string; page: number; totalPages: number; hasNext: boolean } {
  let content = fullContent;
  if (keyword) {
    const needle = keyword.toLowerCase();
    content = content
      .split('\n')
      .filter((line) => line.toLowerCase().includes(needle))
      .join('\n');
  }
  const totalPages = Math.max(1, Math.ceil(content.length / KNOWLEDGE_READ_CHARS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * KNOWLEDGE_READ_CHARS_PER_PAGE;
  return {
    content: content.slice(start, start + KNOWLEDGE_READ_CHARS_PER_PAGE),
    page: currentPage,
    totalPages,
    hasNext: currentPage < totalPages,
  };
}

/**
 * 截断文本并加省略号
 * @param text 原文本
 * @param max 最大长度
 * @returns 截断文本
 */
export function truncateText(text: string, max: number): string {
  const compact = text.replace(/\s+/gu, ' ').trim();
  return compact.length > max ? `${compact.slice(0, max)}…` : compact;
}
