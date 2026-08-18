// info 编码 CLI 前端 UI 类型定义
// info 编码 CLI 面板公共类型定义
import type { ComponentType } from 'react';
import type { CodeCliId } from '../../../../../../../../shared/types/codeCli';

// info 工具元信息（Sidebar / ContentPanel 展示用）
export interface CodeToolMeta {
  id: CodeCliId;
  label: string;
  icon: ComponentType | null | undefined;
}

// info 工具选项（CLI_TOOLS 元素，label 为中文展示文案）
export interface CliToolOption {
  value: CodeCliId;
  label: string;
  icon: ComponentType;
}

// info 工具安装/升级操作状态（提供即时 UI 反馈）
export interface CliToolOperation {
  action: 'install' | 'upgrade' | 'remove';
  status: 'installing' | 'updating' | 'failed';
  error?: string;
}

// info 工具版本状态（由 useCliVersionStatuses 聚合）
export interface VersionStatus {
  installed: boolean;
  // info 是否为系统 PATH 已有安装（面板识别但不受托管：不升级/不卸载）
  isSystemInstalled?: boolean;
  // info 原始安装状态（供卡片渲染 error/updating 等分支）
  installStatus?: string;
  // info 安装失败错误消息（后端持久化）
  installError?: string;
  current: string | null;
  latest: string | null;
  canUpgrade: boolean;
  operation?: CliToolOperation;
}
