import type { WebContents } from 'electron';
import type {
  InteractiveElementEntry,
  PageActionKind,
  PageActionResponse,
  ReadOnlyBlock,
} from '../types';

// info Edge 页面操作 IPC 通道常量（不注册到 IpcMainKey，对齐 TerminalIpcBridge）
export const EDGE_IPC_CHANNEL = {
  // info main → renderer 通道
  ACTION_REQUEST: 'edge:page-action',
  PERCEIVE_REQUEST: 'edge:page-perceive',
  SCREENSHOT_REQUEST: 'edge:page-screenshot',
  TAB_SWITCH: 'edge:switch-tab',      // info P2-3 新增：切换到指定 tab
  TAB_CLOSE: 'edge:close-tab',        // info P2-3 新增：关闭指定 tab
  TAB_CREATE: 'edge:create-tab',      // info P2-3 新增：创建新 tab
  // info renderer → main 通道
  ACTION_RESULT: 'edge:page-action-result',
  PERCEIVE_RESULT: 'edge:page-perceive-result',
  SCREENSHOT_RESULT: 'edge:page-screenshot-result',
} as const;

// info 控制通道（register/unregister，使用 invoke/handle）
export const EDGE_CONTROL_CHANNEL = {
  REGISTER_SESSION: 'edge:register-session',
  UNREGISTER_SESSION: 'edge:unregister-session',
  // info F37 BLK-4 修复：新增导航/销毁事件通知通道
  NAVIGATION_OCCURRED: 'edge:navigation-occurred',
  WEBVIEW_DESTROYED: 'edge:webview-destroyed',
} as const;

// info 超时分级（按操作类型）
// info R2 修复：press/hover 降至 2s 以配合 waitForPageResponse 的 800ms 短超时 + 缓冲
export const IPC_TIMEOUT_MS_BY_ACTION: Record<string, number> = {
  click: 5_000,             // info 普通点击 5s
  type: 5_000,              // info 文本输入 5s
  select: 5_000,            // info 下拉选择 5s
  scroll: 3_000,            // info 滚动 3s
  hover: 2_000,             // info 悬停 2s（轻量操作，配合 R2 短超时 + 缓冲）
  press: 2_000,             // info 按键 2s（轻量操作，配合 R2 短超时 + 缓冲）
  get_element_detail: 5_000,// info 元素详情获取 5s
  perceive: 8_000,          // info 页面感知 8s（DOM 提取较重）
  screenshot: 10_000,       // info 页面截图 10s（capturePage + 缩放压缩较重）
  highlight: 3_000,         // info 元素高亮注入/移除 3s（轻量 DOM 操作）
  navigate: 10_000,         // info 页面导航 10s（loadURL 等待加载）
  javascript: 10_000,       // info P3: JS 执行 10s（复杂脚本可能需要较长时间）
};

// info IPC 请求类型（main → renderer）
export interface EdgeIpcRequest {
  // info 请求唯一标识（格式: {conversationId}-{uuid}）
  requestId: string;
  // info 操作类型
  action: PageActionKind | 'perceive' | 'screenshot' | 'highlight' | 'javascript';
  // info 目标元素 CSS 选择器
  selector?: string;
  // info 输入文本（type 操作时使用）
  text?: string;
  // info 选择值（select 操作时使用）
  value?: string;
  // info 滚动方向（scroll 操作时使用）
  direction?: string;
  // info 滚动量（scroll 操作时使用）
  amount?: number;
  // info 聚焦区域选择器（perceive 操作时使用）
  focusArea?: string;
  // info 按键名（press 操作时使用）
  key?: string;
  // info 页面摘要长度（perceive 操作时使用）
  textSummaryLength?: number;
  // info 是否包含只读内容块（perceive 操作时使用）
  includeReadOnly?: boolean;
  // info 是否穿透 Shadow DOM（perceive 操作时使用）
  pierceShadowDom?: boolean;
  // info JavaScript 代码（javascript 操作时使用）
  script?: string;
  // info 是否按值返回结果（javascript 操作时使用）
  returnByValue?: boolean;
  // info 是否先清空已有内容（type 操作时使用）
  clearBefore?: boolean;
  // info 是否使用 nativeInputValueSetter（type 操作时使用）
  useNativeSetter?: boolean;
  // info highlight 操作：要高亮的元素列表（含 index/selector/boundingRect/isDangerous）
  highlightElements?: Array<{
    index: number;
    selector?: string;
    boundingRect?: { x: number; y: number; width: number; height: number };
    isDangerous?: boolean;
  }>;
  // info highlight 操作：是否移除高亮（true=移除，false=注入）
  highlightRemove?: boolean;
}

// info IPC 响应基础类型
export interface EdgeIpcBaseResponse {
  // info 对应请求的 requestId
  requestId: string;
  // info 操作是否成功
  success: boolean;
  // info 失败时的错误信息
  error?: string;
}

// info 页面操作响应（action-result 通道）
export interface EdgeIpcActionResponse extends EdgeIpcBaseResponse {
  // info 操作结果（成功时为对应 Result 类型，失败时为 PageActionError）
  result?: PageActionResponse;
  // info 操作后自动重新感知的元素列表
  perceivedElements?: InteractiveElementEntry[];
}

// info 页面感知响应（perceive-result 通道）
export interface EdgeIpcPerceiveResponse extends EdgeIpcBaseResponse {
  // info 感知结果（success=true 时有效）
  elements?: InteractiveElementEntry[];
  pageTitle?: string;
  url?: string;
  viewport?: { scrollX: number; scrollY: number; width: number; height: number; pageWidth?: number; pageHeight?: number };
  pageTextSummary?: string;
  // info DOM 树文本串行化（对齐 page-agent flatTreeToString）
  domTreeText?: string;
  // info 只读内容块（类型与 PagePerceiveResult.readOnlyBlocks 一致）
  readOnlyBlocks?: ReadOnlyBlock[];
}

// info 页面截图响应（screenshot-result 通道，F37 新增）
export interface EdgeIpcScreenshotResponse extends EdgeIpcBaseResponse {
  // info 已保存的截图文件路径（在渲染进程侧通过 invoke 保存到缓存目录），success=true 时有效
  filePath?: string;
  // info 截图宽度（像素）
  width?: number;
  // info 截图高度（像素）
  height?: number;
}

// info 联合类型（handleIpcResponse 接收）
export type EdgeIpcResponse = EdgeIpcActionResponse | EdgeIpcPerceiveResponse | EdgeIpcScreenshotResponse;

// info 待处理请求（对齐 TerminalIpcBridge.PendingRequest）
export interface PendingRequest {
  // info resolve 回调
  resolve: (value: unknown) => void;
  // info reject 回调
  reject: (reason: Error) => void;
  // info 超时定时器
  timer: NodeJS.Timeout;
  // info 记录目标 webContents id，用于安全校验
  targetWebContentsId: number;
}

// info 会话与标签页映射条目（conversationId === tabId，二级映射）
export interface SessionMapping {
  // info BrowserWindow 引用（多窗口隔离）
  window: import('electron').BrowserWindow;
  // info 当前活跃标签页的 webContents（conversationId === tabId，1:1 对应）
  activeWebContents: WebContents;
  // info webview 的真实 webContentsId（用于 PageControllerBridge 正确注入）
  // info 由渲染进程在 webview 就绪后通过 edge:update-webview-contents 更新
  webviewWebContentsId?: number;
}

// info 注册会话请求参数
export interface RegisterSessionParams {
  // info 会话 ID（=== tabId）
  conversationId: string;
  // info 标签页 ID（=== conversationId）
  tabId: string;
  // info webview 的 webContentsId（用于 PageControllerBridge 注入到正确的 webContents）
  webContentsId?: number;
}

// info 注销会话请求参数
export interface UnregisterSessionParams {
  // info 会话 ID
  conversationId: string;
}
