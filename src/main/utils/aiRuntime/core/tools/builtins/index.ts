import type { ToolRegistry } from '../ToolRegistry';
import { createWebSearchToolEntry, createWebFetchToolEntry } from './WebSearchTool';
import { createKbListToolEntry, createKbTreeToolEntry } from './KnowledgeListTool';
import { createAskUserQuestionToolEntry } from './AskUserQuestionTool';
import { createMemorySaveToolEntry } from './MemorySaveTool';
import { createMemorySearchToolEntry } from './MemorySearchTool';
import { createMemoryListToolEntry } from './MemoryListTool';
import { createMemoryDeleteToolEntry } from './MemoryDeleteTool';
import { createKbSearchToolEntry, createKbGrepToolEntry } from './KnowledgeSearchTool';
import { createKbReadToolEntry } from './KnowledgeReadTool';
import { createKbManageToolEntry } from './KnowledgeManageTool';
import { createGenerateImageToolEntry } from './PaintingTool';
import { createReadFileToolEntry } from './ReadFileTool';

// info 注册全部内置工具到 ToolRegistry
// info 在 AiRuntimeCore 初始化时调用
// info 注意:技能管理工具已迁移到内置 MCP Server(builtin.skills),不再通过 ToolRegistry 注册
export function registerBuiltinTools(reg: ToolRegistry): void {
  reg.register(createWebSearchToolEntry());
  reg.register(createWebFetchToolEntry());
  reg.register(createKbListToolEntry());
  reg.register(createAskUserQuestionToolEntry());
  reg.register(createMemorySaveToolEntry());
  reg.register(createMemorySearchToolEntry());
  reg.register(createMemoryListToolEntry());
  reg.register(createMemoryDeleteToolEntry());
  // info 知识库工具（搜索/精确匹配/读取/管理/树形结构）
  reg.register(createKbSearchToolEntry());
  reg.register(createKbGrepToolEntry());
  reg.register(createKbReadToolEntry());
  reg.register(createKbManageToolEntry());
  reg.register(createKbTreeToolEntry());
  // info 图像生成工具
  reg.register(createGenerateImageToolEntry());
  // info 附件读取工具（受 hasFileAttachments 门控）
  reg.register(createReadFileToolEntry());
}
