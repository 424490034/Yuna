/**
 * OpenClaw 工具注册表
 * 工具 ID 与 OpenClaw Gateway 实际注册的工具名称保持一致
 * 参照 openclaw/src/agents/tool-catalog.ts 中的 CORE_TOOL_DEFINITIONS
 */

/* 工具定义 */
export interface ToolDefinition {
  /* 工具 ID，与 OpenClaw Gateway 注册名一致 */
  id: string;
  /* 工具显示名称 */
  name: string;
  /* 工具描述 */
  description: string;
}

/* 工具分区定义 */
export interface ToolSection {
  /* 分区 ID */
  id: string;
  /* 分区显示名称 */
  label: string;
  /* 分区下的工具列表 */
  tools: ToolDefinition[];
}

/* 文件系统工具分区 */
const FS_TOOLS: ToolDefinition[] = [
  { id: 'read', name: 'Read', description: '读取文件内容' },
  { id: 'write', name: 'Write', description: '创建或覆盖文件' },
  { id: 'edit', name: 'Edit', description: '精确编辑文件' },
  { id: 'apply_patch', name: 'Apply Patch', description: '补丁文件' },
  { id: 'glob', name: 'Glob', description: '文件模式匹配' },
  { id: 'grep', name: 'Grep', description: '搜索文件内容' },
];

/* 运行时工具分区 */
const RUNTIME_TOOLS: ToolDefinition[] = [
  { id: 'exec', name: 'Exec', description: '执行 shell 命令' },
  { id: 'process', name: 'Process', description: '管理后台进程' },
  { id: 'code_execution', name: 'Code Execution', description: '运行沙箱远程分析' },
];

/* Web 工具分区 */
const WEB_TOOLS: ToolDefinition[] = [
  { id: 'web_search', name: 'Web Search', description: '网络搜索' },
  { id: 'web_fetch', name: 'Web Fetch', description: '获取网页内容' },
  { id: 'x_search', name: 'X Search', description: '搜索 X 帖子' },
];

/* 记忆工具分区 */
const MEMORY_TOOLS: ToolDefinition[] = [
  { id: 'memory_search', name: 'Memory Search', description: '语义搜索记忆' },
  { id: 'memory_get', name: 'Memory Get', description: '读取记忆文件' },
];

/* 会话工具分区 */
const SESSIONS_TOOLS: ToolDefinition[] = [
  { id: 'sessions_spawn', name: 'Sessions Spawn', description: '创建子智能体' },
  { id: 'sessions_list', name: 'Sessions List', description: '列出会话' },
  { id: 'sessions_history', name: 'Sessions History', description: '查看会话历史' },
  { id: 'sessions_send', name: 'Sessions Send', description: '发送会话消息' },
  { id: 'sessions_yield', name: 'Sessions Yield', description: '让出回合接收子代理结果' },
  { id: 'subagents', name: 'Subagents', description: '管理子代理' },
  { id: 'session_status', name: 'Session Status', description: '会话状态' },
];

/* UI 工具分区 */
const UI_TOOLS: ToolDefinition[] = [
  { id: 'browser', name: 'Browser', description: '控制浏览器' },
  { id: 'canvas', name: 'Canvas', description: '控制画布' },
];

/* 消息工具分区 */
const MESSAGING_TOOLS: ToolDefinition[] = [
  { id: 'message', name: 'Message', description: '发送消息' },
];

/* 自动化工具分区 */
const AUTOMATION_TOOLS: ToolDefinition[] = [
  { id: 'cron', name: 'Cron', description: '定时任务' },
  { id: 'gateway', name: 'Gateway', description: '网关控制' },
];

/* 代理管理工具分区 */
const AGENTS_TOOLS: ToolDefinition[] = [
  { id: 'agents_list', name: 'Agents List', description: '列出代理' },
  { id: 'update_plan', name: 'Update Plan', description: '更新计划' },
];

/* 媒体工具分区 */
const MEDIA_TOOLS: ToolDefinition[] = [
  { id: 'image', name: 'Image', description: '图像理解' },
  { id: 'image_generate', name: 'Image Generate', description: '图像生成' },
  { id: 'music_generate', name: 'Music Generate', description: '音乐生成' },
  { id: 'video_generate', name: 'Video Generate', description: '视频生成' },
  { id: 'tts', name: 'TTS', description: '文本转语音' },
];

/* 节点工具分区 */
const NODES_TOOLS: ToolDefinition[] = [
  { id: 'nodes', name: 'Nodes', description: '节点和设备管理' },
];

/* 完整工具分区列表 */
export const TOOL_SECTIONS: ToolSection[] = [
  { id: 'fs', label: '文件系统', tools: FS_TOOLS },
  { id: 'runtime', label: '运行时', tools: RUNTIME_TOOLS },
  { id: 'web', label: 'Web', tools: WEB_TOOLS },
  { id: 'memory', label: '记忆', tools: MEMORY_TOOLS },
  { id: 'sessions', label: '会话', tools: SESSIONS_TOOLS },
  { id: 'ui', label: 'UI', tools: UI_TOOLS },
  { id: 'messaging', label: '消息', tools: MESSAGING_TOOLS },
  { id: 'automation', label: '自动化', tools: AUTOMATION_TOOLS },
  { id: 'agents', label: '代理管理', tools: AGENTS_TOOLS },
  { id: 'media', label: '媒体', tools: MEDIA_TOOLS },
  { id: 'nodes', label: '节点', tools: NODES_TOOLS },
];

/* 所有工具的平铺列表（用于快速查找） */
export const ALL_TOOLS: ToolDefinition[] = TOOL_SECTIONS.flatMap(
  (section) => section.tools,
);

/* 已知错误 ID 到正确 ID 的映射（用于兼容旧配置） */
export const LEGACY_TOOL_ID_MAP: Record<string, string> = {
  bash: 'exec',
  webSearch: 'web_search',
  webFetch: 'web_fetch',
  memory: 'memory_search',
  skills: '',
  mcp: '',
};

/* 将旧版工具 ID 迁移为正确 ID */
export function migrateLegacyToolIds(ids: string[]): string[] {
  return ids
    .map((id) => LEGACY_TOOL_ID_MAP[id] ?? id)
    .filter((id) => id.length > 0);
}
