// info 能力工具共用契约：外置浏览器在 worker 内的执行面
// info 能力依赖随 worker 打包链路分发的上游包，主进程与渲染层不可引用

import type { BrowserInvocationPreferences } from '../../../../../../shared/ide/capabilitySettings';

/** 能力工具文本内容块 */
export interface CapabilityTextBlock {
  type: 'text';
  text: string;
}

/** 能力工具图片内容块（图片回注必经路径） */
export interface CapabilityImageBlock {
  type: 'image';
  data: string;
  mimeType: string;
}

/** 能力工具内容块 */
export type CapabilityContentBlock = CapabilityTextBlock | CapabilityImageBlock;

/** 能力工具执行结果 */
export interface CapabilityToolResult {
  content: CapabilityContentBlock[];
  details?: unknown;
  isError?: boolean;
  /** 供主进程路由使用的可信能力结果分类 */
  outcome?: 'success' | 'unavailable' | 'business-error';
}

/** 能力工具反向主机桥（内置浏览器 / CUA / 首选浏览器恢复由主进程执行） */
export interface CapabilityHostBridge {
  /** 请求主机执行目标动作；失败时抛错 */
  requestHost(target: 'restore' | 'builtin' | 'cua', request: unknown): Promise<unknown>;
}

/** 能力工具处理器 */
export interface CapabilityToolHandler {
  /** 工具名 */
  name: string;
  /** 工具描述（模型可见） */
  description: string;
  /** 参数 wire JSON Schema */
  parameters: Record<string, unknown>;
  /** 执行入口 */
  invoke(
    params: unknown,
    signal?: AbortSignal,
    preferences?: BrowserInvocationPreferences,
    bridge?: CapabilityHostBridge,
  ): Promise<CapabilityToolResult>;
  /** 释放资源（会话结束时调用；不持有外部资源的处理器可不实现） */
  close?(): Promise<void> | void;
}

/** 能力工具会话（上游 ToolSession 最小面） */
export interface CapabilityToolSession {
  /** 当前工作目录 */
  cwd: string;
  /** 是否有界面 */
  hasUI: boolean;
  /** 能力层设置实例（独立于常驻套件：外置浏览器有头） */
  settings: unknown;
  /** 会话文件（上游必填，本 IDE 场景恒为空） */
  getSessionFile(): null;
  /** 会话派生进程（上游必填，本 IDE 场景恒为空） */
  getSessionSpawns(): null;
  /** 会话标识（浏览器标签归属依赖） */
  getSessionId(): string;
  /** 活跃模型名（分档挂点） */
  getActiveModelString?(): string | undefined;
  /** 外置浏览器登录态策略（auto=常用浏览器优先；dedicated=仅 Yuna profile） */
  getExternalBrowserMode?(): 'auto' | 'dedicated';
  /** relay 端点注入（探活命中动态端口后调用；写会话设置运行时层供引擎选择浏览器） */
  setRelayEndpointUrl?(url: string): void;
  /** 浏览器截图产物目录（设置后上游保存全分辨率原图到该目录；缺省落系统临时目录） */
  browserScreenshotDir?: string;
  /** 输出产物分配（长输出溢出的全文落盘位置；可经 artifact:// 引用回读） */
  allocateOutputArtifact?(kind: string): Promise<{ id?: string; path?: string } | undefined>;
}

/** 上游能力返回的原始结果形状 */
interface UpstreamActionResult {
  content?: { type: string; text?: string; data?: string; mimeType?: string }[];
  details?: unknown;
  isError?: boolean;
}

/** 结构化明细序列化为文本（无明细时返回空串） */
function serializeDetails(details: unknown): string {
  if (details === undefined || details === null) {
    return '';
  }
  if (typeof details === 'string') {
    return details;
  }
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

/** 上游结果转能力结果：文本块 + 图片块 + 结构化明细 */
export function toCapabilityToolResult(raw: unknown): CapabilityToolResult {
  const source = (raw ?? {}) as UpstreamActionResult;
  const content: CapabilityContentBlock[] = [];
  for (const block of source.content ?? []) {
    if (block.type === 'text' && typeof block.text === 'string') {
      content.push({ type: 'text', text: block.text });
      continue;
    }
    if (block.type === 'image' && typeof block.data === 'string' && block.data.length > 0) {
      content.push({
        type: 'image',
        data: block.data,
        mimeType: typeof block.mimeType === 'string' ? block.mimeType : 'image/png',
      });
    }
  }
  const detailsText = serializeDetails(source.details);
  if (detailsText) {
    content.push({ type: 'text', text: detailsText });
  }
  return { content, details: source.details, isError: source.isError === true };
}
