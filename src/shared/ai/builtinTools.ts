// info 内置工具定义
// info 与 cherry-studio 的 src/shared/ai/builtinTools.ts 对齐
// info 定义 Claude Code 内置工具列表和描述符

import type { Tool } from './tool';

// info 创建内置工具辅助函数
function builtinTool(name: string, description: string, defaultPrompt: boolean): Tool {
  return {
    id: name,
    name,
    description,
    origin: 'builtin',
    approval: defaultPrompt ? 'prompt' : 'auto',
  };
}

// info Claude Code 内置工具列表
// info 参考 https://docs.anthropic.com/en/docs/claude-code/settings#tools-available-to-claude
export const claudeCodeBuiltinTools: Tool[] = [
  builtinTool('Bash', 'Executes shell commands in your environment', true),
  builtinTool('Edit', 'Makes targeted edits to specific files', true),
  builtinTool('Glob', 'Finds files based on pattern matching', false),
  builtinTool('Grep', 'Searches for patterns in file contents', false),
  builtinTool('MultiEdit', 'Performs multiple edits on a single file atomically', true),
  builtinTool('NotebookEdit', 'Modifies Jupyter notebook cells', true),
  builtinTool('NotebookRead', 'Reads and displays Jupyter notebook contents', false),
  builtinTool('Read', 'Reads the contents of files', false),
  builtinTool('Task', 'Runs a sub-agent to handle complex, multi-step tasks', false),
  builtinTool('TodoWrite', 'Creates and manages structured task lists', false),
  builtinTool('WebFetch', 'Fetches content from a specified URL', true),
  builtinTool('WebSearch', 'Performs web searches with domain filtering', true),
  builtinTool('Write', 'Creates or overwrites files', true),
];

// info Claude Code 内置工具描述符（轻量版，不含审批策略）
export interface ClaudeToolDescriptor {
  id: string;
  name: string;
  description?: string;
  origin: 'builtin';
}

// info 生成 Claude Code 内置工具描述符列表
export function claudeCodeBuiltinToolDescriptors(): ClaudeToolDescriptor[] {
  return claudeCodeBuiltinTools.map((tool) => ({
    id: tool.id,
    name: tool.name,
    description: tool.description,
    origin: 'builtin',
  }));
}