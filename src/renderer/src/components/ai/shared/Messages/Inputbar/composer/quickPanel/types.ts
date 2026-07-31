// info QuickPanel 类型定义 — 面板组件间通信的数据结构
// info 基于 Cherry Studio QuickPanel 设计规范迁移
import type React from 'react';

// info 面板关闭动作类型
export type QuickPanelCloseAction =
  | 'enter'
  | 'click'
  | 'esc'
  | 'outsideclick'
  | 'enter_empty'
  | string
  | undefined;

// info 面板触发信息
export interface QuickPanelTriggerInfo {
  type: 'input' | 'button';
  position?: number;
  originalText?: string;
}

// info 输入适配器接口 — 连接编辑器与面板的输入桥接
export interface QuickPanelInputAdapter {
  getText: () => string;
  getCursorOffset?: () => number;
  insertText: (text: string) => void;
  insertToken?: (token: unknown) => void;
  deleteTriggerRange: (range: { from: number; to: number }) => void;
  focus: () => void;
  subscribeInput?: (listener: (event?: QuickPanelInputEvent) => void) => () => void;
}

// info 输入事件
export interface QuickPanelInputEvent {
  isComposing?: boolean;
  cause?: 'user-input' | 'state-sync';
}

// info 面板回调选项
export interface QuickPanelCallBackOptions {
  context: QuickPanelContextType;
  action: QuickPanelCloseAction;
  item: QuickPanelListItem;
  parentPanel?: QuickPanelOpenOptions;
  queryAnchor?: number;
  searchText?: string;
  inputAdapter?: QuickPanelInputAdapter;
}

// info 键盘事件类型
export type QuickPanelKeyDownEvent = KeyboardEvent | React.KeyboardEvent<HTMLElement>;

// info 键盘事件处理函数
export type QuickPanelKeyDownHandler = (event: QuickPanelKeyDownEvent) => boolean;

// info 过滤函数类型
export type QuickPanelFilterFn = (
  item: QuickPanelListItem,
  searchText: string,
  fuzzyRegex: RegExp,
  pinyinCache: WeakMap<QuickPanelListItem, string>,
) => boolean;

// info 排序函数类型
export type QuickPanelSortFn = (
  items: QuickPanelListItem[],
  searchText: string,
) => QuickPanelListItem[];

// info 面板打开选项
export interface QuickPanelOpenOptions {
  // info 面板标题（显示在底部左侧）
  title?: string;
  // info 面板项列表
  list: QuickPanelListItem[];
  // info 默认选中索引
  defaultIndex?: number;
  // info 每页显示数量
  pageSize?: number;
  // info 是否支持多选
  multiple?: boolean;
  // info 只读面板（不显示行选择，不执行操作）
  readOnly?: boolean;
  // info 面板标识符号（如 / # @）
  symbol: string;
  // info 触发信息
  triggerInfo?: QuickPanelTriggerInfo;
  // info 输入查询锚点偏移
  queryAnchor?: number;
  // info 是否跟踪输入查询
  trackInputQuery?: boolean;
  // info 初始搜索文本（按钮打开的面板使用）
  initialSearchText?: string;
  // info 操作前回调
  beforeAction?: (options: QuickPanelCallBackOptions) => void;
  // info 操作后回调
  afterAction?: (options: QuickPanelCallBackOptions) => void;
  // info 关闭回调
  onClose?: (options: QuickPanelCallBackOptions) => void;
  // info 父面板（返回导航使用）
  parentPanel?: QuickPanelOpenOptions;
  // info 外部管理列表（跳过过滤/自动关闭）
  manageListExternally?: boolean;
  // info 自定义过滤函数
  filterFn?: QuickPanelFilterFn;
  // info 自定义排序函数
  sortFn?: QuickPanelSortFn;
}

// info 面板列表项
export interface QuickPanelListItem {
  // info 稳定标识（用于选中更新和 DOM key）
  id?: string;
  // info 显示标签
  label: React.ReactNode | string;
  // info 描述文本
  description?: React.ReactNode | string;
  // info 额外搜索文本（当 label/description 不是纯文本时使用）
  filterText?: string;
  // info 搜索别名（不可见，仅用于搜索匹配）
  searchAliases?: readonly string[];
  // info 图标
  icon: React.ReactNode | string;
  // info 后缀内容
  suffix?: React.ReactNode | string;
  // info 是否选中
  isSelected?: boolean;
  // info 是否为菜单项（展开子面板）
  isMenu?: boolean;
  // info 是否禁用
  disabled?: boolean;
  // info 是否隐藏
  hidden?: boolean;
  // info 始终可见（不参与过滤，始终置顶）
  alwaysVisible?: boolean;
  // info 固定在底部（不参与虚拟列表滚动）
  fixedToBottom?: boolean;
  // info 操作后保持面板打开
  keepOpenOnAction?: boolean;
  // info 选中回调
  action?: (options: QuickPanelCallBackOptions) => void;
}

// info 面板上下文类型 — 通过 React Context 传递给子组件
export interface QuickPanelContextType {
  // info 打开面板
  readonly open: (options: QuickPanelOpenOptions) => void;
  // info 关闭面板
  readonly close: (action?: QuickPanelCloseAction, searchText?: string) => void;
  // info 更新项选中状态
  readonly updateItemSelection: (targetItem: QuickPanelListItem, isSelected: boolean) => void;
  // info 更新整个列表
  readonly updateList: (newList: QuickPanelListItem[]) => void;
  // info 面板是否可见
  readonly isVisible: boolean;
  // info 当前面板符号
  readonly symbol: string;
  // info 面板项列表
  readonly list: QuickPanelListItem[];
  // info 面板标题
  readonly title?: string;
  // info 默认选中索引
  readonly defaultIndex: number;
  // info 每页显示数量
  readonly pageSize: number;
  // info 是否多选
  readonly multiple: boolean;
  // info 是否只读
  readonly readOnly?: boolean;
  // info 触发信息
  readonly triggerInfo?: QuickPanelTriggerInfo;
  // info 查询锚点
  readonly queryAnchor?: number;
  // info 是否跟踪输入查询
  readonly trackInputQuery?: boolean;
  // info 初始搜索文本
  readonly initialSearchText?: string;
  // info 父面板
  readonly parentPanel?: QuickPanelOpenOptions;
  // info 外部管理列表
  readonly manageListExternally?: boolean;
  // info 上次关闭动作
  readonly lastCloseAction?: QuickPanelCloseAction;
  // info 过滤函数
  readonly filterFn?: QuickPanelFilterFn;
  // info 排序函数
  readonly sortFn?: QuickPanelSortFn;
  // info 是否填充可用高度
  readonly fillToAvailableHeight: boolean;
  // info 设置填充高度
  readonly setFillToAvailableHeight: (fill: boolean) => void;
  // info 分发键盘事件
  readonly dispatchKeyDown: (event: QuickPanelKeyDownEvent) => boolean;
  // info 获取面板代数
  readonly getPanelGeneration: () => number;
  // info 注册键盘事件处理
  readonly registerKeyDownHandler: (handler: QuickPanelKeyDownHandler | undefined) => () => void;
  // info 关闭回调
  readonly onClose?: (options: QuickPanelCallBackOptions) => void;
  // info 操作前回调
  readonly beforeAction?: (options: QuickPanelCallBackOptions) => void;
  // info 操作后回调
  readonly afterAction?: (options: QuickPanelCallBackOptions) => void;
}

// info 面板滚动触发类型
export type QuickPanelScrollTrigger = 'initial' | 'keyboard' | 'none';