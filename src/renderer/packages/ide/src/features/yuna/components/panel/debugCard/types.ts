// info debug（DAP）卡片类型面：与主进程 debugDetailsView 的分组/视图形态保持同构
// info 主进程推送事件 { type: 'ide_debug_result', action, view } 与 tool_call 段双来源收敛为本块类型

/** debug 结果按 action 语义分组（与主进程 DebugActionGroup 一致） */
export type DebugActionGroup =
  | 'session'
  | 'flow'
  | 'breakpoint'
  | 'inspect'
  | 'eval'
  | 'memory'
  | 'text';

/** debug 结构化视图（主进程推送的 view 载荷形态） */
export interface DebugStructuredView {
  /** action 语义分组 */
  group: DebugActionGroup;
  /** 本次调试 action 名 */
  action: string;
  /** 工具是否成功 */
  ok: boolean;
  /** 已知键结构化载荷（无可提取结构时为 null） */
  payload: Record<string, unknown> | null;
  /** 结构化缺失时的纯文本兜底 */
  fallbackText: string;
}

/** 渲染层 debug 卡片块（AgentDebugCard 输入） */
export type DebugViewBlock = {
  /** 卡片唯一键（事件场景取 toolCallId，工具段场景取段序号兜底） */
  id: string;
  /** action 语义分组 */
  kind: DebugActionGroup;
  /** 本次调试 action 名 */
  action: string;
  /** 工具是否成功 */
  ok: boolean;
  /** 单行摘要（action 名 + 关键参数） */
  summary: string;
  /** 结构化载荷（null 时走 fallbackText） */
  payload: Record<string, unknown> | null;
  /** 纯文本兜底 */
  fallbackText: string;
};

/** 主进程 ide_debug_result 推送事件最小面 */
export interface IdeDebugResultEvent {
  type: 'ide_debug_result';
  threadId?: string;
  action?: string;
  view?: unknown;
}
