/**
 * 会话 HTML 导出：共享类型与尺寸常量
 *
 * 口径：
 * - 导出结果固定为单文件 HTML，体积与各字段长度均设上限；
 * - 颜色等视觉常量集中在主题模块，本文件只承载结构约定。
 */

/** 工具调用展示数据 */
export interface HtmlSessionToolCall {
  /** 工具名 */
  name: string;
  /** 调用参数（可选，已序列化文本） */
  input?: string;
  /** 工具输出（可选，已序列化文本） */
  output?: string;
  /** 是否成功（缺省视为成功） */
  success?: boolean;
}

/** 会话消息（已脱敏） */
export interface HtmlSessionMessage {
  /** 角色 */
  role: string;
  /** 内容 */
  content: string;
  /** 时间戳（毫秒，可选） */
  at?: number;
  /** 轮次（可选；缺省按用户消息递增推导） */
  turn?: number;
  /** 工具调用（缺省折叠展示） */
  toolCalls?: readonly HtmlSessionToolCall[];
  /** 内联图片数据地址（附件小图直接嵌入，避免外部资源） */
  imageDataUrl?: string;
}

/** 导出文件体积上限（字节） */
export const HTML_MAX_BYTES = 2 * 1024 * 1024;

/** 体积提示与目录包装预留字节 */
export const SIZE_NOTICE_RESERVE_BYTES = 1200;

/** 单条消息正文最大字符数 */
export const MAX_MESSAGE_CONTENT_CHARS = 200_000;

/** 单条消息最多展示的工具调用数 */
export const MAX_TOOL_CALLS_PER_MESSAGE = 50;

/** 单个工具输出最大字符数 */
export const MAX_TOOL_OUTPUT_CHARS = 60_000;

/** 单个工具参数最大字符数 */
export const MAX_TOOL_INPUT_CHARS = 8_000;

/** 单条消息工具字段合计字符预算 */
export const MAX_TOOL_TOTAL_CHARS = 120_000;

/** 工具输出折叠预览字符数 */
export const TOOL_PREVIEW_CHARS = 1_200;

/** 目录预览字符数 */
export const TOC_PREVIEW_CHARS = 40;

/** 消息锚点前缀 */
export const ANCHOR_PREFIX = 'msg-';

/** 截断标记（正文与工具内容共用） */
export const TRUNCATE_MARKER = '\n…（内容超限，已截断）';

/** 角色显示名 */
export const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
  subagent: '子会话',
  attachment: '附件',
};

/**
 * 角色转 CSS 类名
 *
 * @param role 原始角色
 * @returns 仅含小写字母、数字、下划线与连字符的类名
 */
export function roleClassName(role: string): string {
  const normalized = role
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'unknown';
}

/**
 * 推导每条消息的轮次
 *
 * @param messages 消息序列
 * @returns 与消息一一对应的轮次
 */
export function resolveTurns(messages: readonly HtmlSessionMessage[]): number[] {
  let current = 0;
  return messages.map((message) => {
    if (message.role === 'user') {
      current += 1;
    }
    return message.turn ?? Math.max(1, current);
  });
}
