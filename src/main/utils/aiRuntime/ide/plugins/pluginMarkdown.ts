/**
 * pluginMarkdown — 插件贡献内容读取（SKILL.md/命令 markdown 通用处理）
 *
 * frontmatter 采用轻量逐行解析（不引入 yaml 依赖），超长内容按上限截断，
 * 所有读取失败均降级为空串，保证扫描过程不因单个文件损坏而中断。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 单文件读取的最大字符数（120KB 截断保护） */
const MAX_PLUGIN_MARKDOWN_CHARS = 120_000;

/** frontmatter 解析结果 */
export interface FrontmatterResult {
  /** 去除 frontmatter 后的正文 */
  body: string;
  /** 逐行解析出的键值对 */
  meta: Record<string, string>;
}

/** 安全读取文本文件（超长截断；缺失/损坏返回空串） */
export function readTextFileSafe(filePath: string, maxChars: number = MAX_PLUGIN_MARKDOWN_CHARS): string {
  try {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return '';
    }
    const text = fs.readFileSync(filePath, 'utf8');
    if (text.length > maxChars) {
      return `${text.slice(0, maxChars)}\n\n… (truncated)`;
    }
    return text;
  } catch {
    return '';
  }
}

/** 解析简易 frontmatter（`---` 包裹的 `key: value` 逐行块） */
export function stripSimpleFrontmatter(md: string): FrontmatterResult {
  const text = md.trim();
  if (!text.startsWith('---')) {
    return { body: md, meta: {} };
  }
  const end = text.indexOf('\n---', 3);
  if (end < 0) {
    return { body: md, meta: {} };
  }
  const yamlBlock = text.slice(3, end).trim();
  const body = text.slice(end + 4).trim();
  const meta: Record<string, string> = {};
  for (const line of yamlBlock.split('\n')) {
    const match = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/);
    if (!match) {
      continue;
    }
    meta[match[1]!] = (match[2] ?? '').replace(/^["']|["']$/g, '').trim();
  }
  return { body, meta };
}

/** 提取正文第一个一级标题（无则返回 null） */
export function firstMarkdownHeading(body: string): string | null {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    const match = trimmed.match(/^#\s+(.+)$/);
    if (match) {
      return match[1]!.trim();
    }
  }
  return null;
}

/** 在根目录内解析声明路径（越界返回 null，防路径穿越） */
export function resolvePathWithinRoot(root: string, declaredPath: string): string | null {
  const resolvedRoot = path.resolve(root);
  const resolvedPath = path.resolve(root, declaredPath);
  const rel = path.relative(resolvedRoot, resolvedPath);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }
  return resolvedPath;
}

/** 统一转为 POSIX 风格相对路径（跨平台稳定展示） */
export function relativePluginPath(root: string, filePath: string): string {
  return path.relative(root, filePath).replace(/\\/g, '/');
}

/** 宽松读取字符串数组（字符串单值或数组过滤空白项） */
export function asStringArray(value: unknown): string[] {
  if (typeof value === 'string' && value.trim()) {
    return [value.trim()];
  }
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim());
}
