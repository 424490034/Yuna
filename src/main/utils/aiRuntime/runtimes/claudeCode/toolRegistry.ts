// info Claude Code 工具声明式注册表
// info 作为工具元数据的唯一数据源，驱动后端策略和编辑对话框目录 UI
// info 每个工具声明自己的元数据、依赖关系，运行时启用/禁用集合由这些声明派生

// info 工具分类类型
export type ClaudeToolCategory = 'shell' | 'file' | 'search' | 'orchestration' | 'media' | 'context'

// info 工具可见性策略类型
// info user 表示在编辑对话框中可见，internal 表示始终启用但对 UI 隐藏，disabled 表示始终阻止
export type ClaudeToolExposure = 'user' | 'internal' | 'disabled'

// info 工具描述符定义接口
export interface ClaudeToolDescriptorDef {
  // info 运行时原生工具名（SDK 裸名或 mcp__server__wire 格式）
  name: string
  // info 工具描述文案
  description: string
  // info 可见性策略
  exposure: ClaudeToolExposure
  // info 工具分类
  category: ClaudeToolCategory
  // info 依赖的其他工具名列表（任一被禁用则当前工具也被禁用）
  dependsOn?: string[]
  // info 工具输入参数 Schema
  inputSchema: Record<string, unknown>
}

// info 工具分类显示顺序（用于编辑对话框目录分区排序）
export const CLAUDE_TOOL_CATEGORIES: readonly ClaudeToolCategory[] = [
  'file',
  'shell',
  'search',
  'context',
  'orchestration',
  'media',
]

// info Bash 工具的输入 Schema
const BASH_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    command: { type: 'string', description: '要执行的 shell 命令' },
  },
  required: ['command'],
}

// info Batch 工具的输入 Schema
const BATCH_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    invocations: {
      type: 'array',
      description: '批量执行的工具调用列表',
      items: { type: 'object' },
    },
  },
  required: ['invocations'],
}

// info Read 工具的输入 Schema
const READ_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    file_path: { type: 'string', description: '要读取的文件绝对路径' },
    offset: { type: 'number', description: '读取起始行号' },
    limit: { type: 'number', description: '读取行数上限' },
  },
  required: ['file_path'],
}

// info Edit 工具的输入 Schema
const EDIT_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    file_path: { type: 'string', description: '要编辑的文件绝对路径' },
    old_string: { type: 'string', description: '要替换的原文内容' },
    new_string: { type: 'string', description: '替换后的新内容' },
  },
  required: ['file_path', 'old_string', 'new_string'],
}

// info MultiEdit 工具的输入 Schema
const MULTI_EDIT_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    file_path: { type: 'string', description: '要编辑的文件绝对路径' },
    edits: {
      type: 'array',
      description: '批量编辑操作列表',
      items: { type: 'object' },
    },
  },
  required: ['file_path', 'edits'],
}

// info Write 工具的输入 Schema
const WRITE_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    file_path: { type: 'string', description: '要写入的文件绝对路径' },
    content: { type: 'string', description: '写入的文件内容' },
  },
  required: ['file_path', 'content'],
}

// info NotebookEdit 工具的输入 Schema
const NOTEBOOK_EDIT_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    notebook_path: { type: 'string', description: 'Jupyter 笔记本绝对路径' },
    cell_id: { type: 'string', description: '要编辑的单元格 ID' },
    new_source: { type: 'string', description: '新的单元格源码内容' },
  },
  required: ['notebook_path', 'cell_id', 'new_source'],
}

// info Glob 工具的输入 Schema
const GLOB_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    pattern: { type: 'string', description: '文件名匹配模式' },
    path: { type: 'string', description: '搜索的根目录' },
  },
  required: ['pattern'],
}

// info Grep 工具的输入 Schema
const GREP_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    pattern: { type: 'string', description: '正则匹配模式' },
    path: { type: 'string', description: '搜索的根目录' },
    glob: { type: 'string', description: '文件名过滤模式' },
    output_mode: { type: 'string', description: '输出模式' },
  },
  required: ['pattern'],
}

// info WebSearch 工具的输入 Schema
const WEB_SEARCH_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    query: { type: 'string', description: '搜索关键词' },
  },
  required: ['query'],
}

// info WebFetch 工具的输入 Schema
const WEB_FETCH_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    url: { type: 'string', description: '要抓取内容的 URL' },
  },
  required: ['url'],
}

// info Task 工具的输入 Schema
const TASK_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    description: { type: 'string', description: '子任务描述' },
    prompt: { type: 'string', description: '子任务执行提示词' },
  },
  required: ['description', 'prompt'],
}

// info Agent 工具的输入 Schema
const AGENT_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    description: { type: 'string', description: '子代理任务描述' },
    prompt: { type: 'string', description: '子代理执行提示词' },
  },
  required: ['description', 'prompt'],
}

// info ExitPlanMode 工具的输入 Schema
const EXIT_PLAN_MODE_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    plan: { type: 'string', description: '要呈现的计划内容' },
  },
  required: ['plan'],
}

// info EnterPlanMode 工具的输入 Schema
const ENTER_PLAN_MODE_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  required: [],
}

// info ListAllowedTools 工具的输入 Schema
const LIST_ALLOWED_TOOLS_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  required: [],
}

// info TaskCreate 工具的输入 Schema
const TASK_CREATE_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    content: { type: 'string', description: '任务内容描述' },
    priority: { type: 'string', description: '任务优先级' },
  },
  required: ['content'],
}

// info TaskGet 工具的输入 Schema
const TASK_GET_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    id: { type: 'string', description: '任务唯一标识' },
  },
  required: ['id'],
}

// info TaskUpdate 工具的输入 Schema
const TASK_UPDATE_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    id: { type: 'string', description: '任务唯一标识' },
    status: { type: 'string', description: '任务新状态' },
  },
  required: ['id'],
}

// info TaskList 工具的输入 Schema
const TASK_LIST_INPUT_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {},
  required: [],
}

// info 工具定义注册表（声明式单一数据源）
export const CLAUDE_TOOL_DEFS: ClaudeToolDescriptorDef[] = [
  // info shell 分类工具
  {
    name: 'Bash',
    description: '在当前环境中执行 shell 命令',
    exposure: 'user',
    category: 'shell',
    inputSchema: BASH_INPUT_SCHEMA,
  },
  {
    name: 'Batch',
    description: '批量执行多个工具调用',
    exposure: 'internal',
    category: 'shell',
    inputSchema: BATCH_INPUT_SCHEMA,
  },

  // info file 分类工具
  {
    name: 'Read',
    description: '读取文件内容',
    exposure: 'user',
    category: 'file',
    inputSchema: READ_INPUT_SCHEMA,
  },
  {
    name: 'Edit',
    description: '对指定文件进行定向编辑',
    exposure: 'user',
    category: 'file',
    inputSchema: EDIT_INPUT_SCHEMA,
  },
  {
    name: 'MultiEdit',
    description: '对同一文件批量执行多次编辑',
    exposure: 'user',
    category: 'file',
    inputSchema: MULTI_EDIT_INPUT_SCHEMA,
  },
  {
    name: 'Write',
    description: '创建或覆盖写入文件',
    exposure: 'user',
    category: 'file',
    inputSchema: WRITE_INPUT_SCHEMA,
  },
  {
    name: 'NotebookEdit',
    description: '修改 Jupyter 笔记本单元格',
    exposure: 'user',
    category: 'file',
    inputSchema: NOTEBOOK_EDIT_INPUT_SCHEMA,
  },

  // info search 分类工具
  {
    name: 'Glob',
    description: '基于模式匹配查找文件',
    exposure: 'user',
    category: 'search',
    inputSchema: GLOB_INPUT_SCHEMA,
  },
  {
    name: 'Grep',
    description: '在文件内容中搜索匹配模式',
    exposure: 'user',
    category: 'search',
    inputSchema: GREP_INPUT_SCHEMA,
  },
  {
    name: 'WebSearch',
    description: '执行网络搜索并支持域名过滤',
    exposure: 'user',
    category: 'search',
    inputSchema: WEB_SEARCH_INPUT_SCHEMA,
  },
  {
    name: 'WebFetch',
    description: '抓取并读取指定 URL 的网页内容',
    exposure: 'user',
    category: 'search',
    inputSchema: WEB_FETCH_INPUT_SCHEMA,
  },

  // info orchestration 分类工具
  {
    name: 'Task',
    description: '运行子代理处理复杂的多步骤任务',
    exposure: 'user',
    category: 'orchestration',
    dependsOn: [],
    inputSchema: TASK_INPUT_SCHEMA,
  },
  {
    name: 'Agent',
    description: '运行子代理处理复杂的多步骤任务',
    exposure: 'internal',
    category: 'orchestration',
    inputSchema: AGENT_INPUT_SCHEMA,
  },
  {
    name: 'ExitPlanMode',
    description: '退出计划模式并呈现计划',
    exposure: 'user',
    category: 'orchestration',
    inputSchema: EXIT_PLAN_MODE_INPUT_SCHEMA,
  },
  {
    name: 'EnterPlanMode',
    description: '进入计划模式',
    exposure: 'user',
    category: 'orchestration',
    inputSchema: ENTER_PLAN_MODE_INPUT_SCHEMA,
  },

  // info context 分类工具
  {
    name: 'ListAllowedTools',
    description: '列出当前会话允许使用的工具',
    exposure: 'user',
    category: 'context',
    inputSchema: LIST_ALLOWED_TOOLS_INPUT_SCHEMA,
  },
  {
    name: 'TaskCreate',
    description: '创建结构化任务',
    exposure: 'user',
    category: 'context',
    inputSchema: TASK_CREATE_INPUT_SCHEMA,
  },
  {
    name: 'TaskGet',
    description: '根据 ID 获取任务',
    exposure: 'user',
    category: 'context',
    inputSchema: TASK_GET_INPUT_SCHEMA,
  },
  {
    name: 'TaskUpdate',
    description: '更新任务状态',
    exposure: 'user',
    category: 'context',
    inputSchema: TASK_UPDATE_INPUT_SCHEMA,
  },
  {
    name: 'TaskList',
    description: '列出所有任务',
    exposure: 'user',
    category: 'context',
    inputSchema: TASK_LIST_INPUT_SCHEMA,
  },
]

// info 返回 SDK descriptor 格式的工具描述符列表
// info 仅包含 exposure 不为 disabled 的工具
export function claudeRegistrySdkDescriptors(): Array<{
  name: string
  description: string
  inputSchema: Record<string, unknown>
}> {
  return CLAUDE_TOOL_DEFS.filter((def) => def.exposure !== 'disabled').map((def) => ({
    name: def.name,
    description: def.description,
    inputSchema: def.inputSchema,
  }))
}

// info 返回 exposure 为 user 的工具名列表
export function claudeUserFacingTools(): string[] {
  return CLAUDE_TOOL_DEFS.filter((def) => def.exposure === 'user').map((def) => def.name)
}

// info 判断工具名是否为 MCP 工具（以 mcp__ 前缀标识）
export function isMcpTool(toolName: string): boolean {
  return toolName.startsWith('mcp__')
}

// info MCP 工具标签映射
// info 为 MCP 线工具名（mcp__server__wire）提供友好标签，用于 UI 展示
export const MCP_TOOL_LABELS: Record<string, string> = {
  'mcp__cherry-tools__web_search': '互联网搜索',
  'mcp__cherry-tools__web_fetch': '网页抓取',
  'mcp__cherry-tools__kb_search': '知识库搜索',
  'mcp__cherry-tools__kb_read': '知识库读取',
  'mcp__cherry-tools__kb_list': '知识库列表',
  'mcp__cherry-tools__kb_manage': '知识库管理',
  'mcp__cherry-tools__report_artifacts': '报告制品',
  'mcp__cherry-tools__cron': '定时任务',
  'mcp__cherry-tools__notify': '通知',
  'mcp__cherry-tools__config': '配置管理',
  'mcp__agent-memory__memory_search': '记忆搜索',
  'mcp__agent-memory__memory_save': '记忆保存',
  'mcp__agent-memory__memory_list': '记忆列表',
  'mcp__agent-memory__memory_delete': '记忆删除',
  'mcp__agent-memory__knowledge_search': '知识搜索',
  'mcp__agent-memory__knowledge_list': '知识列表',
  'mcp__agent-memory__knowledge_read': '知识读取',
  'mcp__agent-memory__knowledge_manage': '知识管理',
  'mcp__assistant__navigate': '导航',
  'mcp__assistant__diagnose': '诊断',
}

// info 获取 MCP 工具的友好标签
// info 如果未找到标签映射，返回原始工具名
export function getMcpToolLabel(toolName: string): string {
  return MCP_TOOL_LABELS[toolName] ?? toolName
}

// info 为工具描述符列表添加友好标签
// info 遍历工具描述符，为 MCP 工具添加 displayLabel 字段
export function labelMcpToolDescriptors<T extends { name: string }>(
  descriptors: T[],
): Array<T & { displayLabel?: string }> {
  return descriptors.map((desc) => {
    const label = getMcpToolLabel(desc.name)
    if (label !== desc.name) {
      return { ...desc, displayLabel: label }
    }
    return desc
  })
}
