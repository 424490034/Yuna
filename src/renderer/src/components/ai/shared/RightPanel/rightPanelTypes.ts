// info RightPanel 类型定义 — capability 模式
import type { ReactNode } from 'react';

// info 单个面板能力
export interface RightPanelCapability {
  // info 唯一标识
  id: string;
  // info 显示标签
  label: string;
  // info 图标（ReactNode，如 antd Icon）
  icon: ReactNode;
  // info 面板内容组件
  component: ReactNode;
}

// info RightPanel 上下文值
export interface RightPanelContextValue {
  // info 是否打开
  open: boolean;
  // info 当前活跃面板 ID
  activePanelId: string | null;
  // info 当前活跃面板能力（为 null 时表示无面板激活）
  activeCapability: RightPanelCapability | null;
  // info 已注册的所有面板能力
  capabilities: RightPanelCapability[];
  // info 打开指定面板（若已打开同面板则关闭）
  togglePanel: (panelId: string) => void;
  // info 关闭面板
  closePanel: () => void;
  // info 设置右侧面板展开状态
  setOpen: (open: boolean) => void;
}