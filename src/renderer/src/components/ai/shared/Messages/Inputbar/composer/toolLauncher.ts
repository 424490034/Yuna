// info Composer 工具启动器类型定义
// info 定义工具启动器的种类、来源、操作选项等核心类型

import type { ReactNode } from 'react';
import type {
  QuickPanelContextType,
  QuickPanelInputAdapter,
  QuickPanelListItem,
  QuickPanelOpenOptions,
  QuickPanelTriggerInfo,
} from './quickPanel/types';

// info 工具启动器种类
export type ComposerToolLauncherKind = 'command' | 'panel' | 'dialog' | 'group';

// info 工具启动器来源
export type ComposerToolLauncherSource = 'popover' | 'root-panel';

// info 工具启动器操作选项
export interface ComposerToolLauncherActionOptions {
  // info 快捷面板上下文
  quickPanel: QuickPanelContextType;
  // info 输入适配器
  inputAdapter?: QuickPanelInputAdapter;
  // info 触发信息
  triggerInfo?: QuickPanelTriggerInfo;
  // info 父面板
  parentPanel?: QuickPanelOpenOptions;
  // info 查询锚点
  queryAnchor?: number;
  // info 搜索文本
  searchText?: string;
  // info 触发来源
  source: ComposerToolLauncherSource;
}

// info 工具启动器
export interface ComposerToolLauncher {
  // info 唯一标识
  id: string;
  // info 启动器种类
  kind: ComposerToolLauncherKind;
  // info 可见来源（工具必须声明可从中启动的位置）
  sources?: readonly ComposerToolLauncherSource[];
  // info 根面板位置（trailing 渲染在常规启动器之后，默认 leading）
  rootPanelPlacement?: 'trailing';
  // info 排序权重
  order?: number;
  // info 标签
  label: ReactNode | string;
  // info 描述
  description?: ReactNode | string;
  // info 提示文本
  tooltip?: ReactNode | string;
  // info 禁用原因
  disabledReason?: ReactNode | string;
  // info 搜索别名
  searchAliases?: readonly string[];
  // info 图标
  icon: ReactNode | string;
  // info 后缀文本
  suffix?: ReactNode | string;
  // info 是否激活
  active?: boolean;
  // info 是否在激活控件中显示
  showInActiveControls?: boolean;
  // info 是否禁用
  disabled?: boolean;
  // info 是否隐藏
  hidden?: boolean;
  // info 面板符号（当启动器打开的面板与其 id 不同时使用）
  panelSymbol?: string;
  // info 子菜单
  submenu?: ComposerToolLauncher[];
  // info 根面板搜索项（自定义面板拥有的可操作行，在未过滤的根列表中隐藏）
  rootSearchItems?: readonly QuickPanelListItem[];
  // info 执行动作
  action?: (options: ComposerToolLauncherActionOptions) => void;
}