/** 语音讨论会话客户端契约类型（状态 / 指令 / 主进程端点请求响应体）与共享常量 */

import type React from 'react';
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionMessage,
  DiscussionPhase,
  DiscussionRail,
  DiscussionSnapshot,
  ModeratorParticipant,
  PendingFrameChange,
} from '../../../../../../../../shared/ide/discussionSettings';

/** 客户端聚合状态（模态 UI 消费） */
export interface DiscussionClientState {
  /** 会话快照（SSE snapshot 事件 / start 响应） */
  snapshot: DiscussionSnapshot | null;
  /** 当前阶段便捷值 */
  phase: DiscussionPhase | 'idle';
  /** 已过秒数（state 事件驱动，本地定时器兜底每秒 +1 于非 idle 时） */
  elapsedSec: number;
  /** 消息流（snapshot.messages + message/llm-delta 增量维护的渲染列表） */
  messages: DiscussionMessage[];
  /** 进行中 AI 消息的流式文本（llm-delta 累积，assistant 消息入历史后清空） */
  streamingText: string;
  /** 主对话 agent 工具调用中（agent-working 事件置位，正文到达/阶段切换回落） */
  agentWorking: boolean;
  /** 进行中工具调用的角色（主持人编排路径 agent-working 事件携带；null 表示单助手路径） */
  agentWorkingSpeaker: DiscussionMessage['speaker'] | null;
  /** 本轮主持人与专家状态（主持人模式；null 表示隐藏状态条） */
  moderatorRoster: ModeratorParticipant[] | null;
  /** 主持人模式开关（快照 moderatorOn；驱动顶栏按钮态） */
  moderatorOn: boolean;
  /** 发言即打断开关（默认 true；关闭后 VAD 不打断当前播报） */
  interruptOn: boolean;
  /** Rail 状态 */
  rail: DiscussionRail | null;
  /** Pending 变更 */
  pending: PendingFrameChange | null;
  /** Brief */
  brief: DesignBrief | null;
  /** 是否最小化（UI 层状态，hook 持有供 MiniPill 使用） */
  minimized: boolean;
  /** 是否存在待滚动定位的 pending 变更（最小化期间收到 pending-change 时为 true） */
  hasPendingScrollTarget: boolean;
  /** 麦克风静音 */
  muted: boolean;
  /** 最近错误提示 */
  error: string | null;
  /** 采音录制状态（整合 useDiscussionRecorder） */
  recording: boolean;
  /** 麦克风音量镜像 ref（每帧覆盖写入 0~1；UI 经 rAF 读取驱动感应条，读后自衰减回落） */
  volumeRef: React.MutableRefObject<number>;
  /** TTS 播放中（整合 useDiscussionAudio.speaking） */
  speaking: boolean;
  /** 字幕播放进度句 id */
  progressSentenceId: number;
}

/** 客户端指令集合 */
export interface DiscussionClientActions {
  /** 开新会话：清旧状态 → start 指令 → 应用快照 → 连接 SSE → 启动采音 */
  start: () => Promise<void>;
  /** 恢复会话（缺省取最近可恢复会话，可带 sessionId 定向恢复）：无可恢复会话返回 false（调用方走 start） */
  resume: (targetSessionId?: string) => Promise<boolean>;
  /** 结束讨论并收敛：停采音，保留窗口等 brief-ready */
  end: () => Promise<void>;
  /** 结束讨论但不生成 Brief 卡片：停采音并清理主进程会话 */
  finish: () => Promise<void>;
  /** 取消讨论（X 右上角关闭）：fire-and-forget 通知主进程中止会话（不收敛不落盘不产卡） */
  cancel: () => void;
  /** 关闭窗口：断开 SSE + 停采音 + 停播放 + 状态全量清空（brief-ready 后关闭窗口时用） */
  close: () => void;
  /** 切讨论深度 */
  setDepth: (depth: DiscussionDepth) => Promise<void>;
  /** 麦克风静音切换：本地置位 + 采音镜像 + audio mute 上行 */
  setMuted: (muted: boolean) => Promise<void>;
  /** 主持人模式开关（讨论中随时切换；下一轮起生效） */
  setModerator: (moderatorOn: boolean) => Promise<void>;
  /** 发言即打断开关（讨论中随时切换；关闭后 VAD 不打断当前播报） */
  setInterrupt: (interruptOn: boolean) => Promise<void>;
  /** 确认根问题变更 */
  confirmPending: (changeId: string, accept: boolean) => Promise<void>;
  /** 最小化为 MiniPill */
  minimize: () => void;
  /** 还原窗口（存在 pending 变更时返回 true，UI 据此滚动定位） */
  restore: () => boolean;
  /** 上传一段采音（本地递增 segmentId，缓存最近 5 段供识别失败重试） */
  uploadSegment: (wavBase64: string) => void;
  /** 打断能量上行（≥100ms 节流） */
  sendVad: (rms: number) => void;
  /** 识别失败重试：以原 segmentId 重传缓存音频（无缓存返回 false） */
  retrySegment: (segmentId: string) => boolean;
  /** 上行文本附件：session attach 指令（Task 13 附件链路） */
  sendAttachment: (name: string, content: string) => Promise<void>;
}

/** 会话客户端完整 API（状态 + 指令，模态 UI 消费与测试 mock 用） */
export type DiscussionClientApi = DiscussionClientState & DiscussionClientActions;

/** 会话指令请求体（与主进程 session 端点契约一致） */
export interface DiscussionSessionBody {
  /** 指令 */
  action:
    | 'start'
    | 'end'
    | 'finish'
    | 'cancel'
    | 'remove'
    | 'depth'
    | 'setMuted'
    | 'setModerator'
    | 'setInterrupt'
    | 'confirmPending'
    | 'resume'
    | 'attach';
  /** 发起窗口 id（start/resume 必填：主进程据此派发主对话线程 chat:send 与事件归属） */
  yunaWinId?: string;
  /** 会话 id（end/depth/setMuted/confirmPending/attach 必填） */
  sessionId?: string;
  /** 深度（depth 必填） */
  depth?: DiscussionDepth;
  /** 静音（setMuted 必填） */
  muted?: boolean;
  /** 主持人模式开关（setModerator 必填） */
  moderatorOn?: boolean;
  /** 发言即打断开关（setInterrupt 必填） */
  interruptOn?: boolean;
  /** 变更 id（confirmPending 必填） */
  changeId?: string;
  /** 接受与否（confirmPending 必填） */
  accept?: boolean;
  /** 附件文件名（attach 必填） */
  name?: string;
  /** 附件文本内容（attach 必填） */
  content?: string;
}

/** 会话指令响应体 */
export interface DiscussionSessionBodyResponse {
  /** 是否成功 */
  ok: boolean;
  /** 会话 id */
  sessionId: string;
  /** 指令后最新快照 */
  snapshot: DiscussionSnapshot | null;
}

/** 音频上行请求体（与主进程 audio 端点契约一致） */
export interface DiscussionAudioBody {
  /** 上行类型 */
  type: 'stt' | 'vad' | 'mute';
  /** 会话 id */
  sessionId?: string;
  /** 段 id（stt 必填） */
  segmentId?: string;
  /** 音频 base64（stt 必填） */
  audioBase64?: string;
  /** 能量值（vad 必填） */
  level?: number;
  /** 时间戳（vad 必填） */
  ts?: number;
  /** 静音（mute 必填） */
  muted?: boolean;
  /** 渲染层最近一次转写文本（vad 可选，backchannel 让位裁决用） */
  lastText?: string;
  /** 该文本产生时间戳（vad 携带 lastText 时必带） */
  lastTextTs?: number;
}

/** 分段缓存容量（FIFO 淘汰，供识别失败重试） */
export const SEGMENT_CACHE_LIMIT = 5;

/** VAD 上行节流间隔（毫秒） */
export const VAD_THROTTLE_MS = 100;

/** 错误提示自动清除间隔（毫秒） */
export const ERROR_CLEAR_MS = 3000;
