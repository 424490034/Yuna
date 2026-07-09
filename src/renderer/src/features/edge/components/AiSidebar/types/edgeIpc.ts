// info F37-AI浏览器智能体 Renderer 端 IPC 类型定义
// info 与 main process 的 edgeIpcBridge.ts 中的类型保持一致

// info 页面操作类型
export type PageActionKind =
  | 'click'
  | 'type'
  | 'scroll'
  | 'select'
  | 'hover'
  | 'press'
  | 'get_element_detail';

// info IPC 请求类型（main → renderer）
export interface EdgeIpcRequest {
  // info 请求唯一标识（格式: {conversationId}-{uuid}）
  requestId: string;
  // info 操作类型
  action: PageActionKind | 'perceive' | 'screenshot' | 'highlight';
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
  // info 是否先清空已有内容（type 操作时使用）
  clearBefore?: boolean;
  // info 是否使用 nativeInputValueSetter（type 操作时使用）
  useNativeSetter?: boolean;
  // info highlight 操作：要高亮的元素列表
  highlightElements?: Array<{
    index: number;
    selector?: string;
    boundingRect?: { x: number; y: number; width: number; height: number };
    isDangerous?: boolean;
  }>;
  // info highlight 操作：是否移除高亮（true=移除）
  highlightRemove?: boolean;
  // info navigate 操作：导航目标 URL
  url?: string;
}

// info 可交互元素索引条目
export interface InteractiveElementEntry {
  index: number;
  tagName: string;
  role: string;
  accessibleName: string;
  textPreview: string;
  selector: string;
  availableActions: string[];
  keyAttributes?: Record<string, string>;
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    docX?: number;
    docY?: number;
  };
  // info 是否为危险操作元素
  isDangerous?: boolean;
  // info 危险原因
  dangerReason?: string;
}

// info 只读内容块
export interface ReadOnlyBlock {
  index: number;
  type: string;
  textPreview: string;
  selector: string;
}

// info IPC 响应基础类型
export interface EdgeIpcBaseResponse {
  requestId: string;
  success: boolean;
  error?: string;
}

// info 页面操作响应（action-result 通道）
export interface EdgeIpcActionResponse extends EdgeIpcBaseResponse {
  result?: unknown;
  perceivedElements?: InteractiveElementEntry[];
}

// info 页面感知响应（perceive-result 通道）
export interface EdgeIpcPerceiveResponse extends EdgeIpcBaseResponse {
  elements?: InteractiveElementEntry[];
  pageTitle?: string;
  url?: string;
  viewport?: { scrollX: number; scrollY: number; width: number; height: number; pageWidth?: number; pageHeight?: number };
  pageTextSummary?: string;
  domTreeText?: string;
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
