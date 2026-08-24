// info Agent 运行时能力声明
// info 纯数据模块：描述每种运行时（claude-code / dsh）支持的能力面
// info 渲染层与主进程共享，用于运行时选择器、模型过滤、工具目录展示

import { DSH_BUILTIN_TOOLS } from './dshBuiltinTools';
import type { SlashCommand } from './slashCommands';

// info 运行时能力接口
export interface AgentRuntimeCapabilities {
  // info 运行时选择器显示名
  label: string;
  // info 支持的权限模式
  permissionModes: readonly string[];
  // info plan/small 模型分层字段
  modelTiers: boolean;
  // info 心跳编排
  heartbeat: boolean;
  // info 知识库
  knowledgeBases: boolean;
  // info MCP server 桥接
  mcp: boolean;
  // info 技能
  skills: boolean;
  // info 内置斜杠命令
  slashCommands: readonly SlashCommand[];
  // info 创建默认权限模式
  createDefaults: { permissionMode: string };
  // info 流适配器打上的 transport 标签
  transport: string;
}

// info 全部权限模式
const ALL_PERMISSION_MODES = [
  'default',
  'plan',
  'acceptEdits',
  'auto',
  'bypassPermissions',
] as const;

// info Claude Code 内置命令（真实目录由 query.supportedCommands() 返回）
const CLAUDE_CODE_BUILTIN_COMMANDS: readonly SlashCommand[] = [
  { command: '/clear', description: '开始新对话并清空上下文' },
  { command: '/compact', description: '压缩对话以释放上下文' },
  { command: '/context', description: '以彩色网格可视化当前上下文占用' },
  { command: '/usage', description: '显示会话成本与用量统计' },
];

// info dsh 命令由客户端派发（运行时不解析斜杠文本），经 bridge command 帧下发
const DSH_BUILTIN_COMMANDS: readonly SlashCommand[] = [
  { command: '/compact', description: '压缩对话历史以释放上下文' },
  {
    command: '/goal',
    description: '设置或管理会话目标: [<objective>|edit <objective>|pause|resume|clear]',
  },
];

// info 运行时能力注册表
export const AGENT_RUNTIME_CAPABILITIES = {
  'claude-code': {
    label: 'Advanced: Claude Agent',
    permissionModes: ALL_PERMISSION_MODES,
    modelTiers: true,
    heartbeat: true,
    knowledgeBases: true,
    mcp: true,
    skills: true,
    slashCommands: CLAUDE_CODE_BUILTIN_COMMANDS,
    createDefaults: { permissionMode: 'default' },
    transport: 'claude-agent',
  },
  dsh: {
    label: 'DeepSeek Harness',
    // info plan 模式由 bridge 策略强制（dsh 自身 plan 模式仅为引导）；
    // info 不含 auto —— dsh 无模型侧自动放行分类器
    permissionModes: ALL_PERMISSION_MODES.filter((mode) => mode !== 'auto'),
    modelTiers: false,
    heartbeat: false,
    knowledgeBases: true,
    // info 完整会话 MCP 集桥接为审批门控的 dsh 原生工具
    mcp: true,
    // info 启用的托管技能作为 composition 唯一技能根（customSkillDirs）
    skills: true,
    slashCommands: DSH_BUILTIN_COMMANDS,
    createDefaults: { permissionMode: 'default' },
    transport: 'dsh-agent',
  },
} as const satisfies Record<string, AgentRuntimeCapabilities>;

// info 运行时类型
export type AgentRuntimeType = keyof typeof AGENT_RUNTIME_CAPABILITIES;

// info 获取运行时能力（未知类型返回 undefined）
export function getAgentRuntimeCapabilities(
  type: string,
): AgentRuntimeCapabilities | undefined {
  return (AGENT_RUNTIME_CAPABILITIES as Record<string, AgentRuntimeCapabilities>)[
    type
  ];
}

// info 获取运行时内置工具目录（dsh 专用，claude-code 由 SDK 返回）
export function getRuntimeBuiltinTools(
  type: string,
): readonly { id: string; category: string }[] {
  if (type !== 'dsh') return [];
  return DSH_BUILTIN_TOOLS.map((tool) => ({
    id: tool.name,
    category: tool.category,
  }));
}
