/**
 * 扩展同步 CDP 调试钩子的类型面（供钩子实现与页面侧 window 扩展共用）。
 */

/** 输出通道描述（面板下拉同口径字段） */
export interface OutputDebugChannel {
  /** 通道 id */
  id: string;
  /** 展示名 */
  label: string;
  /** 是否日志型通道 */
  log: boolean;
}

/** 输出通道事件（选择 / 活动通道） */
export interface OutputDebugEvent {
  /** 事件类型 */
  kind: 'select' | 'active';
  /** 通道 id */
  id: string;
}

/** 视图显隐事件 */
export interface ViewDebugEvent {
  /** 视图 id */
  id: string;
  /** 是否可见 */
  visible: boolean;
}

/** 输出调试面 */
export interface OutputDebugApi {
  /** 全部通道描述 */
  getChannels(): OutputDebugChannel[];
  /** 通道当前文本 */
  getContent(channelId: string): string;
  /** 注册测试通道（可带日志资源键） */
  registerChannel(input: { id: string; label: string; log?: boolean; resourceKey?: string }): boolean;
  /** 注销测试通道 */
  unregisterChannel(channelId: string): void;
  /** 直接追加通道文本 */
  append(channelId: string, text: string): void;
  /** 追加日志内容源文本 */
  appendLog(resourceKey: string, text: string): void;
  /** 触发通道追加更新（官方 Append 语义） */
  update(channelId: string): void;
  /** 显示并激活通道 */
  showChannel(channelId: string, preserveFocus?: boolean): Promise<void>;
  /** 当前活动通道 id */
  getActiveChannelId(): string | null;
  /** 最近一次 showChannel 的 preserveFocus */
  getLastRevealPreserveFocus(): boolean;
  /** 采集到的通道事件 */
  getEvents(): OutputDebugEvent[];
  /** 日志捕获是否已安装 */
  isLogCaptureInstalled(): boolean;
}

/** 视图调试面 */
export interface ViewsDebugApi {
  /** 打开/显示视图 */
  openView(viewId: string, focus?: boolean): Promise<void>;
  /** 关闭/隐藏视图 */
  closeView(viewId: string): void;
  /** 查询视图可见性 */
  isViewVisible(viewId: string): boolean;
  /** 当前可见视图 id 列表 */
  getVisibleViewIds(): string[];
  /** 采集到的显隐事件 */
  getEvents(): ViewDebugEvent[];
}

/** 保存调试面 */
export interface SaveDebugApi {
  /** 写出桥是否已装配 */
  isWriterInstalled(): boolean;
  /** 触发 onWillSave 参与链 */
  runWillSaveParticipants(path: string): Promise<void>;
  /** 通过 IDE 打开链路创建文档模型 */
  openDocument(path: string): Promise<boolean>;
  /** 触发一次官方保存广播（验证 didSave 通知路径） */
  notifySavedForTest(path: string): Promise<void>;
  /** 采集到的官方保存广播路径 */
  getSavedEvents(): string[];
}

/** webview 面板测试入参 */
export interface WebviewPanelTestInput {
  /** 扩展视图类型 */
  viewType: string;
  /** 面板标题 */
  title: string;
  /** 面板 HTML */
  html: string;
}

/** webview 视图测试入参 */
export interface WebviewViewTestInput {
  /** 扩展视图类型 */
  viewType: string;
  /** 视图标题 */
  title: string;
  /** 视图 HTML */
  html: string;
}

/** webview 面板 DOM 状态 */
export interface WebviewPanelState {
  /** 注册表中的面板 */
  panels: Array<{ panelId: string; viewType: string; title: string; visible: boolean }>;
  /** 面板数量 */
  count: number;
}

/** webview 调试面 */
export interface WebviewDebugApi {
  /** 创建面板并打开 tab */
  createPanelForTest(input: WebviewPanelTestInput): { panelId: string; webviewId: string };
  /** 向面板 iframe 发送消息 */
  sendPanelMessageForTest(panelId: string, message: unknown): Promise<boolean>;
  /** 关闭面板并释放实例 */
  closePanelForTest(panelId: string): void;
  /** 读取面板注册状态 */
  getPanelState(): WebviewPanelState;
  /** 面板收到的消息 */
  getPanelMessages(panelId: string): unknown[];
  /** 挂载 webview 视图 */
  mountViewForTest(input: WebviewViewTestInput): { viewType: string; webviewId: string; title: string };
  /** 卸载 webview 视图 */
  unmountViewForTest(viewType: string): void;
}

/** 布局与工作区调试面（宿主能力注入） */
export interface AppDebugApi {
  /** 切到编辑器布局（返回宿主能力是否可用） */
  ensureEditorLayout(): boolean;
  /** 读取当前布局模式 */
  getLayoutMode(): string;
  /** 按绝对路径打开工作区 */
  openWorkspace(path: string): Promise<boolean>;
  /** 读取当前工作区根路径 */
  getWorkspaceRoot(): string;
  /** 设置底部面板显隐 */
  setBottomPanelVisible(visible: boolean): void;
  /** 读取底部面板显隐 */
  getBottomPanelVisible(): boolean;
}

/** 调试钩子总面 */
export interface ExtSyncDebugHooks {
  /** 布局域 */
  app: AppDebugApi;
  /** 输出域 */
  output: OutputDebugApi;
  /** 视图域 */
  views: ViewsDebugApi;
  /** 保存域 */
  save: SaveDebugApi;
  /** webview 域 */
  webview: WebviewDebugApi;
}

/** 调试钩子宿主能力（AppMainWorkspace 装配期注入） */
export interface ExtSyncDebugHostDeps {
  /** 切到编辑器布局 */
  activateEditorLayout?(): void;
  /** 读取当前布局模式 */
  getLayoutMode?(): string;
  /** 按绝对路径打开工作区 */
  openWorkspaceByPath?(path: string): Promise<void>;
  /** 读取当前工作区根路径 */
  getWorkspaceRoot?(): string;
  /** 设置底部面板显隐 */
  setBottomPanelVisible?(visible: boolean): void;
  /** 读取底部面板显隐 */
  getBottomPanelVisible?(): boolean;
}

declare global {
  interface Window {
    /** 扩展同步 CDP 调试钩子（仅开发环境挂载） */
    __yunaExtSyncDebug?: ExtSyncDebugHooks;
  }
}
