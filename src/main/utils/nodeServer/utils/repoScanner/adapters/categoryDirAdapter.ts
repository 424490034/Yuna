/**
 * 分类目录适配器
 * 适配 AI-IDE-Agent 格式
 * 特征：分类文件夹/.md文件，部分含frontmatter
 */
import matter from 'gray-matter';
import type { RepoAdapter, ScannedAgentFile, ParsedAgentDefinition } from '../types';
import { extractStr, extractStrArray, extractH1Title, parseWithBasicRegex } from './adapterUtils';

/* 分类目录适配器 */
export const categoryDirAdapter: RepoAdapter = {
  name: 'category-dir',
  priority: 2,

  /* 检测：存在多个子目录，每个子目录下有.md文件 */
  detect: (files: ScannedAgentFile[]): boolean => {
    const dirSet = new Set<string>();
    for (const f of files) {
      const parts = f.relativePath.split(/[/\\]/);
      if (parts.length >= 2) {
        dirSet.add(parts[0]);
      }
    }
    return dirSet.size >= 2;
  },

  /* 筛选：保留子目录下的.md文件（排除根目录下的.md） */
  filterAgentFiles: (files: ScannedAgentFile[]): ScannedAgentFile[] => {
    return files.filter((f) => {
      const parts = f.relativePath.split(/[/\\]/);
      return parts.length >= 2;
    });
  },

  /* 解析：子目录名作为分类，使用gray-matter解析frontmatter */
  parse: (file: ScannedAgentFile, content: string): ParsedAgentDefinition | null => {
    /* 分类取自第一级子目录名 */
    const parts = file.relativePath.split(/[/\\]/);
    const category = parts.length >= 2 ? parts[0] : file.parentDir;

    try {
      const parsed = matter(content);
      const data = parsed.data as Record<string, unknown>;
      const bodyContent = parsed.content.trim();

      /* 从frontmatter提取字段 */
      const name = extractStr(data, 'name') || extractH1Title(bodyContent) || file.fileName;
      const description = extractStr(data, 'description') || '';
      const role = extractStr(data, 'role') || `你是一位${name}`;
      const goal = extractStr(data, 'goal') || '完成分配的任务';
      const backstory = extractStr(data, 'backstory') || bodyContent || `一位专业的${name}`;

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
        capabilities: extractStrArray(data, 'capabilities'),
        triggerKeywords: [],
        promptContent: bodyContent,
        category,
        icon: extractStr(data, 'icon') || null,
        frontmatter: data,
      };
    } catch {
      /* gray-matter解析失败时降级为基础正则提取 */
      return parseWithBasicRegex(file, content, category);
    }
  },
};
