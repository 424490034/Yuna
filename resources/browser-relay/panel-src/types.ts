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
  | { op: 'tool'; sessionKey: string; status: 'call' | 'result' | 'progress' };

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
