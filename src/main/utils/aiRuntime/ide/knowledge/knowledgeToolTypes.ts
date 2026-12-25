/**
 * knowledgeToolTypes — 统一 knowledge 工具操作共享类型与小工具
 */

// info knowledge 工具静态上下文（由对话装配侧传入）
export interface KnowledgeToolContext {
  /** 当前会话线程 ID */
  threadId: string;
  /** 当前工作区根目录（可空） */
  workspaceRoot?: string;
}

// info 内部操作定义
export interface KnowledgeOperation {
  /** 操作名（knowledge_base_search 等） */
  name: string;
  /** 一句话摘要（list 返回） */
  summary: string;
  /** 完整说明（describe 返回） */
  description: string;
  /** 参数 JSON Schema */
  parameters: Record<string, unknown>;
  /** 执行操作（失败返回 JSON 错误文本，不抛出到入口外层） */
  execute(args: Record<string, unknown>): Promise<string>;
}

// info JSON 错误文本
export function errorText(message: string): string {
  return JSON.stringify({ error: message });
}

// info JSON 文本输出
export function jsonText(value: unknown): string {
  return JSON.stringify(value);
}

// info 判断是否为普通对象
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
