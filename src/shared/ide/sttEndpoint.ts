/**
 * STT 端点检测共享类型（渲染层与主进程的跨进程契约）
 *
 * 仅类型定义、零运行时依赖：面板闭包不得因类型引用触达主进程模块
 * （副作用扫描守卫 renderer→main 架构约束）。
 */

/** 端点检测配置 */
export interface SttEndpointOptions {
  /** 帧时长（毫秒，缺省 20） */
  frameMs?: number;
  /** 语音阈值（缺省 0.15） */
  speechThreshold?: number;
  /** 静音阈值（缺省 0.08） */
  silenceThreshold?: number;
  /** 判定一句话结束所需的连续静音时长（缺省 600ms） */
  silenceMs?: number;
  /** 最短语音时长（缺省 300ms） */
  minSpeechMs?: number;
  /** 是否启用自适应阈值（按环境噪声浮动，缺省 false） */
  adaptiveThreshold?: boolean;
}

/** 端点事件 */
export type SttEndpointEvent =
  | { type: 'speech-start'; atMs: number }
  | { type: 'speech-end'; atMs: number; durationMs: number };

/** 请求动作 */
export type SttEndpointAction = 'start' | 'push' | 'finish' | 'cancel';

/** 请求体 */
export interface SttEndpointRequest {
  /** 动作 */
  action: SttEndpointAction;
  /** 会话 id */
  sessionId: string;
  /** push 时的逐帧能量（0~1） */
  energies?: number[];
  /** start 时的检测配置 */
  options?: SttEndpointOptions;
}

/** 响应体 */
export interface SttEndpointResponse {
  /** 是否执行成功 */
  ok: boolean;
  /** 端点事件 */
  events: SttEndpointEvent[];
  /** 当前是否处于语音段 */
  speaking: boolean;
  /** 错误码 */
  error?: string;
}
