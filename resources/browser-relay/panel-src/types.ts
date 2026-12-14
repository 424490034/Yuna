// info 侧栏 React 版公共类型与最小 chrome 运行时声明（扩展内无 @types/chrome）

/** 面板模型 */
export interface PanelModel {
  id: string;
  provider: string;
  name: string;
  key: string;
}

/** 对话气泡 */
export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  status?: 'streaming' | 'done' | 'aborted';
  /** 思考过程文本（与正文分离，可折叠） */
  thinkingText?: string;
}

/** 主进程回推帧 */
export type PanelFrame =
  | {
      op: 'ready';
      sessionKey: string;
      models?: PanelModel[];
      workspaceRoot?: string;
      theme?: PanelTheme;
    }
  | ({ op: 'theme' } & PanelTheme)
  | { op: 'delta'; sessionKey: string; text: string; kind: 'text' | 'thinking' }
  | { op: 'done'; sessionKey: string; status: 'completed' | 'aborted' }
  | { op: 'error'; sessionKey: string; message: string }
  | { op: 'models'; models: PanelModel[] }
  | { op: 'pastSessions'; sessions: PanelPastSession[] }
  | {
      op: 'tool';
      sessionKey: string;
      status: 'call' | 'result' | 'progress';
      /** 工具标识（后端携带时用于聚合同一调用） */
      id?: string;
      /** 工具名（后端携带时用于生成意图文案） */
      name?: string;
      /** 工具参数（后端携带时用于生成意图文案） */
      args?: unknown;
      /** 模型给出的意图描述 */
      intent?: string;
      /** 失败信息（status=result 且失败时） */
      error?: string;
      /** 工具结果文本（status=result 时） */
      result?: string;
      /** 工具是否成功（status=result 时） */
      success?: boolean;
    }
  | {
      op: 'toolDetail';
      sessionKey: string;
      /** 对应工具调用 id */
      id: string;
      /** 工具名 */
      name?: string;
      /** 工具渲染细节（含文件变更/diff 等） */
      details: unknown;
    }
  | {
      op: 'toolInput';
      sessionKey: string;
      /** 对应工具调用 id */
      id: string;
      /** 工具名 */
      name?: string;
      /** 流式工具入参片段（JSON 文本） */
      partialJson: string;
    }
  | { op: 'download'; download: PanelDownload; tabId?: number };

/** 下载跟踪项 */
export interface PanelDownload {
  /** 下载 id */
  id: number;
  /** 文件名/保存路径 */
  filename?: string;
  /** 状态：in_progress / complete / interrupted */
  state?: string;
  /** 已接收字节 */
  bytesReceived?: number;
  /** 总字节（-1 未知） */
  totalBytes?: number;
  /** 失败信息 */
  error?: string;
}

/** 面板主题（跟随 IDE 外观） */
export interface PanelTheme {
  mode: 'light' | 'dark';
  accent?: string;
  background?: string;
  foreground?: string;
}

/** 历史会话摘要 */
export interface PanelPastSession {
  id: string;
  cwd: string;
  title: string;
  prompt: string;
  modified: number;
}

/** 活动标签响应 */
export interface ActiveTabInfo {
  tabId: number;
  url?: string;
  title?: string;
}

/** 截图图片字节 */
export interface CapturedImage {
  data: string;
  mimeType: string;
}

/** 截图响应 */
export interface CaptureResult {
  image?: Partial<CapturedImage>;
}

/** 面板偏好设置 */
export interface PanelSettings {
  /** 主题偏好：跟随系统 / 明 / 暗 */
  theme: 'system' | 'light' | 'dark';
  /** 新会话默认工作目录 */
  defaultCwd: string;
  /** 新对话行为：附着当前会话 / 新建面板会话 */
  newChat: 'attach' | 'panel';
  /** 页面浮层开关 */
  overlay: { enabled: boolean };
}

/** 定时计划的重复方式 */
export type Schedule =
  | { kind: 'once'; date: string; time: string }
  | { kind: 'daily'; time: string }
  | { kind: 'weekly'; weekday: 0 | 1 | 2 | 3 | 4 | 5 | 6; time: string }
  | { kind: 'monthly'; day: number; time: string }
  | { kind: 'yearly'; month: number; day: number; time: string };

/** 保存的快捷指令，可选定时运行 */
export interface Shortcut {
  id: string;
  /** 斜杠名称（不含斜杠）：[a-z0-9_-]+ */
  name: string;
  prompt: string;
  /** 定时运行的起始网址 */
  startUrl?: string;
  /** 定时计划 */
  schedule?: Schedule;
  /** provider/id，缺省走会话默认 */
  model?: string;
  /** 定时运行的工作目录 */
  cwd?: string;
  /** 使用次数 */
  uses: number;
  /** 创建时间 */
  createdAt: number;
  /** 下一次运行时间（由后台维护） */
  nextRunAt?: number;
  /** 上次运行时间 */
  lastRunAt?: number;
  /** 上次运行失败信息 */
  lastRunError?: string;
}

/** 按站点保存的建议提示词：主机名 → 提示词列表 */
export type PanelSuggestions = Record<string, string[]>;
