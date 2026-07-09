/**
 * 扁平文件适配器
 * 适配 trae-agent-definitions 格式
 * 特征：根目录下.md文件，正文含"提示词"/"何时调用"结构化段落
 */
import type {
  RepoAdapter,
  ScannedAgentFile,
  ParsedAgentDefinition,
} from '../types';
import { extractH1Title, escapeRegExp } from './adapterUtils';

/* 扁平文件适配器 */
export const flatFileAdapter: RepoAdapter = {
  name: 'flat-file',
  priority: 3,

  /* 检测：.md文件直接在根目录，无子目录或极少子目录 */
  detect: (files: ScannedAgentFile[]): boolean => {
    /* 统计根目录下的.md文件数 */
    const rootFiles = files.filter(
      (f) => !f.relativePath.includes('/') && !f.relativePath.includes('\\'),
    );
    /* 根目录下至少有1个.md文件，且不超过2个子目录 */
    if (rootFiles.length === 0) {
      return false;
    }
    const dirSet = new Set<string>();
    for (const f of files) {
      const parts = f.relativePath.split(/[/\\]/);
      if (parts.length >= 2) {
        dirSet.add(parts[0]);
      }
    }
    return dirSet.size <= 2;
  },

  /* 筛选：仅保留.md文件 */
  filterAgentFiles: (files: ScannedAgentFile[]): ScannedAgentFile[] => {
    return files.filter((f) => f.relativePath.endsWith('.md'));
  },

  /* 解析：正则提取"提示词"段和"何时调用"段 */
  parse: (
    file: ScannedAgentFile,
    content: string,
  ): ParsedAgentDefinition | null => {
    /* 提取H1标题作为名称 */
    const h1Title = extractH1Title(content);
    const name = h1Title || file.fileName;

    /* 提取"提示词"段落内容 */
    const promptSection = extractSection(content, [
      '提示词',
      'Prompt',
      '系统提示',
      'System Prompt',
      'Instructions',
      'System Instructions',
    ]);

    /* 提取"何时调用"段落内容 */
    const triggerSection = extractSection(content, [
      '何时调用',
      'When to Use',
      '触发条件',
      'Trigger',
      'Usage',
      'When to Call',
      'Use Case',
    ]);

    /* 提取"角色"段落 */
    const roleSection = extractSection(content, [
      '角色',
      'Role',
      '角色定义',
      'Role Definition',
      'Agent Role',
      'Persona',
    ]);

    /* 提取"目标"段落 */
    const goalSection = extractSection(content, [
      '目标',
      'Goal',
      '任务目标',
      'Objective',
      'Mission',
      'Purpose',
      'Task Goal',
    ]);

    if (!name.trim()) {
      return null;
    }

    return {
      sourcePath: file.relativePath,
      sourceFileName: file.fileName,
      name: name.trim(),
      description: triggerSection ? triggerSection.slice(0, 100) : '',
      role: roleSection || `你是一位${name.trim()}`,
      goal: goalSection || '完成分配的任务',
      backstory: promptSection || content || `一位专业的${name.trim()}`,
      capabilities: [],
      triggerKeywords: triggerSection
        ? triggerSection
            .split(/[，,、\n]/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 5)
        : [],
      promptContent: promptSection || content,
      category: null,
      icon: null,
      frontmatter: null,
    };
  },
};

/**
 * 提取指定标题下的段落内容
 * @param content Markdown内容
 * @param headingPatterns 标题匹配模式列表（按优先级）
 */
function extractSection(
  content: string,
  headingPatterns: string[],
): string | null {
  for (const pattern of headingPatterns) {
    /* 匹配 ## 标题 或 ### 标题，[\s\S]匹配任意字符包括换行 */
    const regex = new RegExp(
      `^#{2,3}\\s+${escapeRegExp(pattern)}\\s*\\n([\\s\\S]*?)(?=^#{1,3}\\s|$(?!\\n))`,
      'm',
    );
    const match = content.match(regex);
    if (match && match[1].trim()) {
      return match[1].trim();
    }
  }
  return null;
}
