// info 工具图标映射系统 - 按工具名映射 antd Icon，替换 emoji

import React from 'react';
import {
  CodeOutlined,
  FileTextOutlined,
  EditOutlined,
  DiffOutlined,
  SearchOutlined,
  GlobalOutlined,
  ApiOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  FileAddOutlined,
  BookOutlined,
  FolderOpenOutlined,
  PlusCircleOutlined,
  InfoCircleOutlined,
  UnorderedListOutlined,
  StopOutlined,
  SyncOutlined,
  CloseCircleOutlined,
  LoginOutlined,
  DatabaseOutlined,
  FileSearchOutlined,
  SendOutlined,
} from '@ant-design/icons';

// info 工具名 -> 图标组件的映射表
const ICON_MAP: Record<string, React.ReactNode> = {
  // info Bash 命令工具
  bash: <CodeOutlined />,
  // info 文件读取工具
  read: <FileTextOutlined />,
  // info 文件写入工具
  write: <EditOutlined />,
  // info 文件编辑工具
  edit: <DiffOutlined />,
  // info 搜索工具
  grep: <SearchOutlined />,
  search: <SearchOutlined />,
  // info 网络搜索工具
  web_search: <GlobalOutlined />,
  websearch: <GlobalOutlined />,
  // info Skill 调用工具
  skill: <ThunderboltOutlined />,
  // info Bash 输出工具
  bash_output: <CodeOutlined />,
  // info 多文件编辑工具
  multi_edit: <FileAddOutlined />,
  // info 笔记本编辑工具
  notebook_edit: <BookOutlined />,
  // info Glob 文件搜索工具
  glob: <FolderOpenOutlined />,
  // info 工具搜索
  tool_search: <ToolOutlined />,
  // info 任务相关工具
  task_create: <PlusCircleOutlined />,
  task_get: <InfoCircleOutlined />,
  task_list: <UnorderedListOutlined />,
  task_output: <CodeOutlined />,
  task_stop: <StopOutlined />,
  task_update: <SyncOutlined />,
  // info 退出计划模式
  exit_plan_mode: <CloseCircleOutlined />,
  // info 进入计划模式
  enter_plan_mode: <LoginOutlined />,
  // info MCP 资源工具
  list_mcp_resources: <DatabaseOutlined />,
  read_mcp_resource: <FileSearchOutlined />,
  // info 发送消息工具
  send_message: <SendOutlined />,
};

// info 获取工具图标 - 按工具名匹配，支持 mcp_ 前缀通配
export function getToolIcon(toolName: string): React.ReactNode {
  // info 转小写匹配
  const lowerName = toolName.toLowerCase();

  // info 精确匹配
  if (ICON_MAP[lowerName]) {
    return ICON_MAP[lowerName];
  }

  // info MCP 工具前缀匹配
  if (lowerName.startsWith('mcp_')) {
    return <ApiOutlined />;
  }

  // info 默认工具图标
  return <ToolOutlined />;
}