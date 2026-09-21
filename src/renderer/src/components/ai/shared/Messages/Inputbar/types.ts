/**
 * Inputbar 相关类型定义。
 */
import type { ReactNode } from 'react';
import type { ComposerSerializedToken } from './composer/types';

// info 快捷操作按钮配置
export interface QuickAction {
  // info 按钮唯一标识
  key: string;
  // info 按钮文字
  label: string;
  // info 按钮图标
  icon?: ReactNode;
  // info 点击回调
  onClick: () => void;
}

// info 文件 UI Part（对应 YuanMessagePart 的 file 类型）
export interface FileUIPart {
  // info 文件名称
  name: string;
  // info MIME 类型
  type: string;
  // info base64 data URL（无本地路径时的兜底，如剪贴板粘贴图片）
  data?: string;
  // info 本地文件绝对路径（优先，供视觉/处理工具按路径读取）
  path?: string;
  // info 文件大小（字节）
  size: number;
  // info 唯一标识
  uid: string;
}

// info 发送消息的完整负载
export interface SendMessagePayload {
  // info 用户输入文本
  text: string;
  // info 序列化的 Token 列表（供消息列表恢复 Token 显示）
  tokens?: ComposerSerializedToken[];
  // info 附件文件列表
  files?: FileUIPart[];
  // info 是否启用 Web 搜索
  webSearch?: boolean;
  // info 是否启用推理链
  thinking?: boolean;
  // info @提及的模型 ID 列表
  mentionedModels?: string[];
  // info F38 子智能体切换：指定本轮使用的子智能体标识（undefined = 使用内置主 Agent）
  agentId?: string;
  // info 选中的知识库 ID 列表，用于限制搜索工具的知识库范围
  knowledgeBaseIds?: number[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
  // info P1: Plan 模式专用 — 计划模型（映射到 ANTHROPIC_DEFAULT_SONNET_MODEL，中等复杂度任务）
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型（映射到 ANTHROPIC_DEFAULT_HAIKU_MODEL，轻量快速任务）
  smallModelId?: string;
  // info $ 指定的工作区路径（覆盖默认 cwd）
  cwd?: string;
}

// info 模型信息
export interface ModelInfo {
  // info 模型唯一标识
  id: string;
  // info 模型显示名称
  name: string;
  // info 提供商标识
  providerId: string;
}