import type { ToolRegistry } from '../ToolRegistry';
import { createWebSearchToolEntry, createWebFetchToolEntry } from './WebSearchTool';
import { createKbListToolEntry } from './KnowledgeListTool';
import { createAskUserQuestionToolEntry } from './AskUserQuestionTool';
import { createMemorySaveToolEntry } from './MemorySaveTool';
import { createMemorySearchToolEntry } from './MemorySearchTool';
import { createMemoryListToolEntry } from './MemoryListTool';
import { createMemoryDeleteToolEntry } from './MemoryDeleteTool';
import { createSkillManageToolEntry } from './SkillManageTool';
import { createKbSearchToolEntry } from './KnowledgeSearchTool';
import { createKbReadToolEntry } from './KnowledgeReadTool';
import { createKbManageToolEntry } from './KnowledgeManageTool';

// info 注册全部内置工具到 ToolRegistry
// info 在 AiRuntimeCore 初始化时调用
// info meta-tools（tool_search/inspect/invoke）改为 per-request 工厂注入（见 applyDeferExposition）
// info 不再全局注册 — per-request 闭包捕获 allowedNames / inspectedNames 才能正确隔离请求
export function registerBuiltinTools(reg: ToolRegistry): void {
  reg.register(createWebSearchToolEntry());
  reg.register(createWebFetchToolEntry());
  reg.register(createKbListToolEntry());
  reg.register(createAskUserQuestionToolEntry());
  reg.register(createMemorySaveToolEntry());
  reg.register(createMemorySearchToolEntry());
  reg.register(createMemoryListToolEntry());
  reg.register(createMemoryDeleteToolEntry());
  // info AI 自主管理技能(搜索/安装/卸载/启停)
  reg.register(createSkillManageToolEntry());
  // info 知识库工具（搜索/读取/管理）
  reg.register(createKbSearchToolEntry());
  reg.register(createKbReadToolEntry());
  reg.register(createKbManageToolEntry());
}
