// info yuna 面板适配层类型：四入口共用的 props 组装输入与输出契约
import type { ComponentProps } from 'react';
import type { AgentChatPanel } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { AgentChatPanelProps } from '../../../../packages/ide/src/features/yuna/panelEntry';
import type { Theme } from '../../../consts/theme';

// info 宿主侧真实消息（终端/壁纸等旧对话内核的通用视图）
export interface YunaPanelChatMessage {
  // info 消息唯一标识
  id?: string;
  // info 消息角色
  role: 'user' | 'assistant';
  // info 消息正文
  content: string;
}

// info 宿主会话列表项
export interface YunaPanelSessionItem {
  // info 会话唯一标识
  id: string;
  // info 会话标题
  title: string;
}

// info 宿主侧对话数据源：只暴露面板渲染与发送必需的真实能力
export interface YunaPanelChatSource {
  // info 当前会话的持久化消息
  messages: ReadonlyArray<YunaPanelChatMessage>;
  // info 是否正在等待模型输出
  isStreaming: boolean;
  // info 发送一条文本消息（可为异步，用于首问建会期间防重）
  sendMessage: (text: string) => void | Promise<void>;
  // info 中止当前生成
  stopGeneration: () => void;
  // info 当前活跃会话标识（无会话时为空）
  activeSessionId?: string | null;
  // info 新建会话（宿主未提供时不展示新会话入口）
  createSession?: () => void | Promise<void>;
  // info 可切换的历史会话列表
  sessions?: ReadonlyArray<YunaPanelSessionItem>;
  // info 切换会话（异步期间宿主展示 loading）
  selectSession?: (id: string) => void | Promise<void>;
  // info 会话列表加载中
  sessionsLoading?: boolean;
}

// info useYunaPanelProps 的输入参数
export interface UseYunaPanelPropsParams {
  // info 宿主真实对话数据源
  chat: YunaPanelChatSource;
  // info 当前工作区/终端目录
  workspacePath?: string;
  // info 点击消息内文件引用时的打开回调
  onOpenWorkspaceFile?: (rel: string) => void;
}

// info 面板公共插槽由宿主注入，这里只产出其余必填 props
export type YunaPanelProps = Omit<
  AgentChatPanelProps,
  'layout' | 'headerExtra' | 'senderPrefix' | 'aboveMessages' | 'footer'
>;

// info 壳上下文 Provider 的完整参数（由真实 yuna hooks 组装，children 由宿主渲染时注入）
export type YunaShellProviderProps = Omit<
  ComponentProps<typeof import('../../../../packages/ide/src/features/yuna/panelEntry').AppShellProviders>,
  'children'
>;

// info useYunaShellProviders 的输入参数
export interface UseYunaShellProvidersParams {
  // info 主应用当前主题，用于作用域配色与外观默认值
  theme: Theme;
  // info 当前工作区/终端目录
  workspacePath?: string;
}

// info 面板组件类型引用，保证适配层与 panelEntry 契约同源
export type YunaAgentChatPanel = typeof AgentChatPanel;
