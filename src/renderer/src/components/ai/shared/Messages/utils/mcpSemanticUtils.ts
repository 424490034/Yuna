// info MCP 工具语义识别模块 - 提供工具图标映射、语义识别、活动描述等功能

import React from 'react';
import {
  CheckSquareOutlined,
  CodeOutlined,
  EditOutlined,
  FileSearchOutlined,
  LinkOutlined,
  RobotOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type { ToolResultPart, YuanMessagePart } from '../../types/parts';
import { isToolResultPart } from '../../types/parts';

// info 使用 React.createElement 替代 JSX，以兼容 .ts 文件
const createIcon = (Component: React.ComponentType): React.ReactNode =>
  React.createElement(Component);

// ==================== 工具图标映射 ====================

// 内置工具名到图标的映射表
const TOOL_ICON_MAP: Record<string, React.ReactNode> = {
  // Bash 命令工具
  bash: createIcon(CodeOutlined),
  Bash: createIcon(CodeOutlined),
  BashOutput: createIcon(CodeOutlined),
  // 文件搜索/读取工具
  Read: createIcon(FileSearchOutlined),
  Glob: createIcon(FileSearchOutlined),
  Grep: createIcon(FileSearchOutlined),
  ToolSearch: createIcon(FileSearchOutlined),
  // 编辑工具
  Edit: createIcon(EditOutlined),
  MultiEdit: createIcon(EditOutlined),
  NotebookEdit: createIcon(EditOutlined),
  Write: createIcon(EditOutlined),
  // 搜索工具
  Search: createIcon(SearchOutlined),
  WebSearch: createIcon(SearchOutlined),
  // 网络抓取工具
  WebFetch: createIcon(LinkOutlined),
  // Skill 工具
  Skill: createIcon(ThunderboltOutlined),
  // 任务相关工具
  Task: createIcon(CheckSquareOutlined),
  TaskCreate: createIcon(CheckSquareOutlined),
  TaskGet: createIcon(CheckSquareOutlined),
  TaskList: createIcon(CheckSquareOutlined),
  TaskOutput: createIcon(CheckSquareOutlined),
  TaskStop: createIcon(CheckSquareOutlined),
  TaskUpdate: createIcon(CheckSquareOutlined),
  TodoWrite: createIcon(CheckSquareOutlined),
  // Agent 工具
  Agent: createIcon(RobotOutlined),
};

/**
 * 获取工具图标
 * @param toolName - 工具名称
 * @returns 对应的 React 图标组件
 */
export function getToolIcon(toolName: string): React.ReactNode {
  // 精确匹配内置工具名
  if (TOOL_ICON_MAP[toolName]) {
    return TOOL_ICON_MAP[toolName];
  }

  // 不区分大小写匹配
  const lowerName = toolName.toLowerCase();
  for (const [key, icon] of Object.entries(TOOL_ICON_MAP)) {
    if (key.toLowerCase() === lowerName) {
      return icon;
    }
  }

  // MCP 工具（以 mcp__ 开头）- 根据语义返回对应图标
  if (lowerName.startsWith('mcp__')) {
    return getMcpIconBySemantic(toolName);
  }

  // 默认工具图标
  return createIcon(ToolOutlined);
}

/**
 * 根据 MCP 工具名称语义返回对应图标
 */
function getMcpIconBySemantic(toolName: string): React.ReactNode {
  const semanticText = normalizeToolSemanticText(toolName);

  if (MCP_DELETE_PATTERN.test(semanticText)) {
    return createIcon(EditOutlined);
  }
  if (MCP_CREATE_PATTERN.test(semanticText)) {
    return createIcon(EditOutlined);
  }
  if (MCP_MODIFY_PATTERN.test(semanticText)) {
    return createIcon(EditOutlined);
  }
  if (MCP_SEARCH_PATTERN.test(semanticText)) {
    return createIcon(FileSearchOutlined);
  }
  if (MCP_VIEW_PATTERN.test(semanticText)) {
    return createIcon(FileSearchOutlined);
  }
  if (MCP_EXECUTE_PATTERN.test(semanticText)) {
    return createIcon(CodeOutlined);
  }
  if (MCP_ANALYZE_PATTERN.test(semanticText)) {
    return createIcon(SearchOutlined);
  }
  if (MCP_SEND_PATTERN.test(semanticText)) {
    return createIcon(LinkOutlined);
  }

  return createIcon(ToolOutlined);
}

// ==================== MCP 语义识别 ====================

// MCP 行为模式匹配正则
const MCP_DELETE_PATTERN = /_(?:delete|remove)_/;
const MCP_CREATE_PATTERN = /_(?:create|insert|new)_/;
const MCP_MODIFY_PATTERN = /_(?:edit|patch|update|write)_/;
const MCP_SEARCH_PATTERN = /_(?:find|query|search)_/;
const MCP_VIEW_PATTERN = /_(?:fetch|get|list|read|view)_/;
const MCP_EXECUTE_PATTERN = /_(?:call|execute|invoke|run)_/;
const MCP_ANALYZE_PATTERN = /_(?:analyze|inspect|summarize)_/;
const MCP_SEND_PATTERN = /_(?:publish|send|upload)_/;

// MCP 行为类型对应的中文描述
const MCP_ACTION_LABELS: Record<string, string> = {
  analyze: '分析',
  create: '创建',
  delete: '删除',
  execute: '执行',
  modify: '修改',
  search: '搜索',
  send: '发送',
  view: '查看',
};

/**
 * 将工具名称规范化，转为下划线格式
 * 例如: "getWeather" → "_get_weather_", "mcp__server__getWeather" → "_mcp__server__get_weather_"
 */
export function normalizeToolName(value: string): string {
  return `_${value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')}_`;
}

/**
 * 获取 MCP 工具的行为类型
 * 根据工具名称中的语义关键词识别行为类型
 */
function getMcpActionFromName(toolName: string): string | undefined {
  const semanticText = normalizeToolSemanticText(toolName);

  if (MCP_DELETE_PATTERN.test(semanticText)) return 'delete';
  if (MCP_CREATE_PATTERN.test(semanticText)) return 'create';
  if (MCP_MODIFY_PATTERN.test(semanticText)) return 'modify';
  if (MCP_SEARCH_PATTERN.test(semanticText)) return 'search';
  if (MCP_VIEW_PATTERN.test(semanticText)) return 'view';
  if (MCP_EXECUTE_PATTERN.test(semanticText)) return 'execute';
  if (MCP_ANALYZE_PATTERN.test(semanticText)) return 'analyze';
  if (MCP_SEND_PATTERN.test(semanticText)) return 'send';

  return undefined;
}

/**
 * 从工具参数中提取运行时行为类型
 * 检查 args 中的 action 字段
 */
function getMcpActionFromArgs(args?: Record<string, unknown>): string | undefined {
  if (!args || typeof args !== 'object') return undefined;

  const action = 'action' in args && typeof args.action === 'string' ? normalizeToolSemanticText(args.action) : '';
  if (MCP_DELETE_PATTERN.test(action) || action === '_delete_') return 'delete';
  if (MCP_CREATE_PATTERN.test(action) || action === '_add_') return 'create';
  if (MCP_MODIFY_PATTERN.test(action)) return 'modify';
  if (MCP_SEND_PATTERN.test(action)) return 'send';
  if (MCP_ANALYZE_PATTERN.test(action)) return 'analyze';
  if (MCP_SEARCH_PATTERN.test(action)) return 'search';
  if (MCP_VIEW_PATTERN.test(action)) return 'view';
  if (MCP_EXECUTE_PATTERN.test(action)) return 'execute';

  return undefined;
}

/**
 * 规范化工具语义文本，用于模式匹配
 * 将驼峰命名转为下划线并包裹在 _ 中
 */
function normalizeToolSemanticText(value: string): string {
  return `_${value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')}_`;
}

/**
 * 获取 MCP 工具的展示信息
 * 仅对 MCP 工具（名称以 mcp_ 开头）返回展示信息，非 MCP 工具返回 undefined
 * @param toolName - 工具名称
 * @param args - 工具调用参数（可选）
 * @returns MCP 展示信息，非 MCP 工具返回 undefined
 */
export function getMcpToolPresentation(
  toolName: string,
  args?: Record<string, unknown>,
): { action?: string; icon: React.ReactNode; target?: string } | undefined {
  const lowerName = toolName.toLowerCase();
  // 非 MCP 工具不处理
  if (!lowerName.startsWith('mcp_')) return undefined;

  // 优先从参数中获取行为类型，其次从工具名称推断
  const action = getMcpActionFromArgs(args) ?? getMcpActionFromName(toolName);
  const icon = getToolIcon(toolName);

  return { action, icon, target: action ? 'relatedContent' : undefined };
}

// ==================== 工具可读活动描述 ====================

/**
 * 获取工具的可读活动描述
 * @param toolName - 工具名称
 * @param args - 工具调用参数（可选）
 * @param isActive - 是否正在执行中
 * @returns 可读的活动描述字符串，或空字符串（无法识别时）
 */
export function getReadableToolActivity(
  toolName: string,
  args?: Record<string, unknown>,
  isActive?: boolean,
): string {
  const lowerName = toolName.toLowerCase();

  // 活动状态前缀
  const prefix = isActive ? '正在' : '';

  switch (lowerName) {
    case 'bash':
    case 'bashoutput': {
      // 检查命令类型
      const command = getStringArg(args, 'command') || '';
      if (command) {
        // 判断是否为安装命令
        if (/\b(?:npm|pnpm|yarn|bun|pip3?|poetry|uv|cargo|go|brew)\s+(?:install|add|get)\b/.test(command)) {
          return prefix + '安装依赖';
        }
        // 判断是否为构建命令
        if (/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|compile)\b|\b(?:vite|next|nuxt)\s+build\b/.test(command)) {
          return prefix + '构建项目';
        }
        // 判断是否为开发服务器命令
        if (/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start)\b/.test(command)) {
          return prefix + '启动开发服务器';
        }
        // 判断是否为 run 命令
        if (/\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+|exec\s+)/.test(command) || /\b(?:cargo|go)\s+run\b/.test(command)) {
          return prefix + '运行脚本';
        }
        return prefix + '执行命令';
      }
      return prefix + '执行命令';
    }

    case 'read': {
      const filePath = getStringArg(args, 'file_path') || getStringArg(args, 'path') || '';
      if (filePath) {
        return prefix + '读取文件: ' + filePath;
      }
      return prefix + '读取文件';
    }

    case 'search':
    case 'grep': {
      const query = getStringArg(args, 'query') || getStringArg(args, 'pattern') || '';
      if (query) {
        return prefix + '搜索: ' + query;
      }
      return prefix + '搜索';
    }

    case 'web_search':
    case 'websearch': {
      const query = getStringArg(args, 'query') || '';
      if (query) {
        return prefix + '搜索: ' + query;
      }
      return prefix + '搜索网络';
    }

    case 'web_fetch':
    case 'webfetch': {
      const url = getStringArg(args, 'url') || '';
      if (url) {
        return prefix + '访问: ' + url;
      }
      return prefix + '访问网页';
    }

    case 'skill': {
      const skillName = getStringArg(args, 'skillName') || getStringArg(args, 'skill_name') || '';
      if (skillName) {
        return prefix + '调用技能: ' + skillName;
      }
      return prefix + '调用技能';
    }

    case 'task':
    case 'taskcreate':
    case 'task_get':
    case 'taskget': {
      const taskName = getStringArg(args, 'name') || getStringArg(args, 'taskName') || getStringArg(args, 'task_name') || '';
      if (taskName) {
        return prefix + '任务: ' + taskName;
      }
      return prefix + '处理任务';
    }

    case 'tasklist':
    case 'task_list': {
      return prefix + '列出任务';
    }

    case 'taskstop':
    case 'task_stop': {
      const taskId = getStringArg(args, 'taskId') || getStringArg(args, 'task_id') || '';
      if (taskId) {
        return prefix + '停止任务: ' + taskId;
      }
      return prefix + '停止任务';
    }

    case 'glob': {
      const pattern = getStringArg(args, 'pattern') || '';
      if (pattern) {
        return prefix + '搜索文件: ' + pattern;
      }
      return prefix + '搜索文件';
    }

    // MCP 工具前缀匹配
    default: {
      if (lowerName.startsWith('mcp__')) {
        const presentation = getMcpToolPresentation(toolName, args);
        if (presentation?.action) {
          const label = MCP_ACTION_LABELS[presentation.action] || '工具调用';
          return isActive ? '正在' + label : label;
        }
        // 提取工具名中的可读部分
        const parts = toolName.split('__');
        const displayName = parts[parts.length - 1] || toolName;
        return prefix + '调用: ' + displayName;
      }

      return '';
    }
  }
}

// ==================== 工具状态判断 ====================

/**
 * 判断工具是否已完成
 * @param status - 工具状态字符串
 * @returns 是否已完成
 */
export function isToolCompleted(status: string): boolean {
  return status === 'done' || status === 'error' || status === 'cancelled' || status === 'success';
}

/**
 * 判断工具是否正在运行
 * @param status - 工具状态字符串
 * @returns 是否正在运行
 */
export function isToolRunning(status: string): boolean {
  return status === 'pending' || status === 'invoking' || status === 'streaming' || status === 'running';
}

// ==================== 工具结果映射构建 ====================

/**
 * 构建 toolCallId -> tool-result 的映射
 * 用于快速查找工具调用对应的结果
 * @param parts - 消息 parts 数组
 * @returns toolCallId -> ToolResultPart 的映射
 */
export function buildToolResultMap(
  parts: YuanMessagePart[],
): Map<string, ToolResultPart> {
  const map = new Map<string, ToolResultPart>();
  for (const part of parts) {
    // 兼容守卫：同时匹配 data-tool-result 与旧持久化 tool-result
    if (isToolResultPart(part)) {
      // 新格式载荷位于 data 字段
      map.set(part.data.toolCallId, part);
    }
  }
  return map;
}

// ==================== 内部工具函数 ====================

/**
 * 从参数对象中安全获取字符串字段
 */
function getStringArg(args: Record<string, unknown> | undefined, key: string): string | undefined {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return undefined;
  const value = (args as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}