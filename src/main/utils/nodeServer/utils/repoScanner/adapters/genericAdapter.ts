/**
 * 通用兜底适配器
 * 适配任何.md文件格式
 * 提取第一个标题作为名称，正文作为promptContent
 */
import type { RepoAdapter, ScannedAgentFile, ParsedAgentDefinition } from '../types';
import { extractH1Title } from './adapterUtils';

/* 通用兜底适配器 */
export const genericAdapter: RepoAdapter = {
  name: 'generic',
  priority: 4,

  /* 始终匹配，优先级最低 */
  detect: (_files: ScannedAgentFile[]): boolean => {
    return true;
  },

  /* 保留所有.md文件 */
  filterAgentFiles: (files: ScannedAgentFile[]): ScannedAgentFile[] => {
    return files;
  },

  /* 解析：提取第一个标题作为名称，正文作为promptContent */
  parse: (file: ScannedAgentFile, content: string): ParsedAgentDefinition | null => {
    /* 提取H1标题 */
    const h1Title = extractH1Title(content);
    const name = h1Title || file.fileName;

    if (!name.trim()) {
      return null;
    }

    /* 去除标题行后的正文 */
    const bodyContent = h1Title ? content.replace(/^#\s+.+$/m, '').trim() : content;

    return {
      sourcePath: file.relativePath,
      sourceFileName: file.fileName,
      name: name.trim(),
      description: bodyContent.slice(0, 200),
      role: `你是一位${name.trim()}`,
      goal: '完成分配的任务',
      backstory: bodyContent || `一位专业的${name.trim()}`,
      capabilities: [],
      triggerKeywords: [],
      promptContent: bodyContent,
      category: file.parentDir,
      icon: null,
      frontmatter: null,
    };
  },
};
