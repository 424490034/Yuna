// info Tern 工具桥公共类型：动作、入参、结构化结果与错误码
// info 只声明契约，不建立连接、不伪造目标

import { type TernTarget } from './browserTernCore';
import { type TernStatus } from './browserTernOperationsCore';
import { type TernSession, type TernSessionState } from './browserTernSessionCore';

/** 作用于单个目标的工具动作 */
export type TernToolTargetAction = 'open' | 'close' | 'select' | 'click' | 'type' | 'key' | 'focus';
/** 工具桥支持的全部动作 */
export type TernToolAction = TernToolTargetAction | 'tabs' | 'targets' | 'status';
/** 工具桥错误码 */
export type TernToolErrorCode =
  | 'invalid-action'
  | 'invalid-input'
  | 'not-connected'
  | 'no-selection'
  | 'stale-target'
  | 'target-not-found'
  | 'target-invalid'
  | 'operation-failed'
  | 'timeout'
  | 'protocol';

/** 工具桥入参 */
export interface TernToolInput {
  /** 动作名 */
  action: string;
  /** 目标编号或文本查询 */
  target?: string;
  /** 打开动作的跳转地址 */
  url?: string;
  /** 点击横向坐标 */
  x?: number;
  /** 点击纵向坐标 */
  y?: number;
  /** 输入文本 */
  text?: string;
  /** 按键名称 */
  key?: string;
  /** 单次操作超时（毫秒） */
  timeoutMs?: number;
}

/** 工具桥结构化错误 */
export interface TernToolError {
  /** 稳定错误码 */
  code: TernToolErrorCode;
  /** 可读错误消息 */
  message: string;
  /** 关联目标编号 */
  target?: string;
}

/** 工具桥目标动作成功结果 */
export interface TernToolTargetResult {
  /** 成功标记 */
  ok: true;
  /** 目标动作名 */
  action: TernToolTargetAction;
  /** 真实目标 */
  target: TernTarget;
  /** 当前已选目标 */
  selectedTarget?: string;
  /** 会话状态 */
  state: TernSessionState;
}

/** 工具桥目标列表成功结果 */
export interface TernToolListResult {
  /** 成功标记 */
  ok: true;
  /** 列表动作名 */
  action: 'tabs' | 'targets';
  /** 真实目标列表 */
  targets: TernTarget[];
  /** 当前已选目标 */
  selectedTarget?: string;
  /** 会话状态 */
  state: TernSessionState;
}

/** 工具桥状态成功结果 */
export interface TernToolStatusResult {
  /** 成功标记 */
  ok: true;
  /** 状态动作名 */
  action: 'status';
  /** 真实面板状态 */
  status: TernStatus;
  /** 最近一次目标列表 */
  targets: TernTarget[];
  /** 当前已选目标 */
  selectedTarget?: string;
  /** 会话状态 */
  state: TernSessionState;
  /** 累计重连次数 */
  reconnects: number;
}

/** 工具桥成功结果 */
export type TernToolSuccess = TernToolTargetResult | TernToolListResult | TernToolStatusResult;

/** 工具桥失败结果 */
export interface TernToolFailure {
  /** 失败标记 */
  ok: false;
  /** 原始动作名 */
  action: string;
  /** 结构化错误 */
  error: TernToolError;
}

/** 工具桥结果 */
export type TernToolResult = TernToolSuccess | TernToolFailure;

/** 工具桥句柄 */
export interface TernToolBridge {
  /** 底层真实会话 */
  readonly session: TernSession;
  /** 执行一次工具动作 */
  run(input: TernToolInput): Promise<TernToolResult>;
  /** 关闭底层会话 */
  close(): void;
}

/** 动作集合，用于运行时判别 */
export const TERN_TOOL_ACTIONS: ReadonlySet<string> = new Set<TernToolAction>([
  'open',
  'close',
  'tabs',
  'targets',
  'select',
  'click',
  'type',
  'key',
  'focus',
  'status',
]);

/** 运行期判别动作名 */
export function isTernToolAction(value: string): value is TernToolAction {
  return TERN_TOOL_ACTIONS.has(value);
}
