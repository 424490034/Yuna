/**
 * Frontmatter适配器
 * 适配 comfyui-custom-node-skills 格式
 * 特征：skills/子目录下有SKILL.md，含YAML frontmatter
 */
import matter from 'gray-matter';
import type { RepoAdapter, ScannedAgentFile, ParsedAgentDefinition } from '../types';
import { extractStr, extractStrArray, parseWithBasicRegex } from './adapterUtils';

/* Frontmatter适配器 */
export const frontmatterAdapter: RepoAdapter = {
  name: 'frontmatter',
  priority: 1,

  /* 检测：存在 skills/ 目录且其中有 SKILL.md 文件 */
  detect: (files: ScannedAgentFile[]): boolean => {
    return files.some(
      (f) => f.relativePath.startsWith('skills/') && f.fileName === 'SKILL',
    );
  },

  /* 筛选：仅保留 skills/ 目录下的 SKILL.md 文件 */
  filterAgentFiles: (files: ScannedAgentFile[]): ScannedAgentFile[] => {
    return files.filter(
      (f) => f.relativePath.startsWith('skills/') && f.fileName === 'SKILL',
    );
  },

  /* 解析：使用gray-matter解析frontmatter */
  parse: (file: ScannedAgentFile, content: string): ParsedAgentDefinition | null => {
    try {
      const parsed = matter(content);
      const data = parsed.data as Record<string, unknown>;
      const bodyContent = parsed.content.trim();

      /* 从frontmatter提取字段 */
      const name = extractStr(data, 'name') || file.fileName;
      const description = extractStr(data, 'description') || '';
      const triggerStr = extractStr(data, 'trigger') || '';

      if (!name.trim()) {
        return null;
      }

      return {
        sourcePath: file.relativePath,
        sourceFileName: file.fileName,
        name: name.trim(),
        description: description.trim(),
        role: `你是一位${name.trim()}`,
        goal: '完成分配的任务',
        backstory: bodyContent || `一位专业的${name.trim()}`,
        capabilities: extractStrArray(data, 'capabilities'),
        triggerKeywords: triggerStr ? triggerStr.split(',').map((s) => s.trim()).filter(Boolean) : [],
        promptContent: bodyContent,
        category: file.parentDir,
        icon: extractStr(data, 'icon') || null,
        frontmatter: data,
      };
    } catch {
      /* gray-matter解析失败时降级为基础正则提取 */
      return parseWithBasicRegex(file, content, file.parentDir);
    }
  },
};
