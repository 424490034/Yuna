// info 语音讨论会话核心内部状态与回合宿主实现：DiscussionTurnHost 适配会话状态
// info 宿主只读会话状态并透传广播，回合逻辑全部在 chat.ts，保持单一职责
import type {
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
  DiscussionRail,
  PendingFrameChange,
  DesignBrief,
} from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionTtsQueue } from './ttsQueue';

/** 会话内部状态（核心 Map 持有；测试白盒注入 pending 用） */
export interface DiscussionSessionState {
  /** 会话 id */
  sessionId: string;
  /** 当前阶段 */
  phase: DiscussionPhase;
  /** 讨论深度 */
  depth: 1 | 2 | 3;
  /** 麦克风静音 */
  muted: boolean;
  /** 创建墙钟（毫秒） */
  startedAt: number;
  /** 消息历史 */
  messages: DiscussionMessage[];
  /** Rail 状态 */
  rail: DiscussionRail;
  /** Pending 根问题变更 */
  pending: PendingFrameChange | null;
  /** 当前打断世代 */
  ttsEpoch: number;
  /** TTS 队列（start 时按生效配置构建） */
  ttsQueue: DiscussionTtsQueue;
  /** 回合中止控制器（回合开始时创建，打断/结束时 abort） */
  abortController: AbortController | null;
  /** 收敛产物 brief */
  brief: DesignBrief | null;
}

/**
 * 回合宿主：把会话状态适配成 chat.ts 的 DiscussionTurnHost 形状
 */
export class DiscussionTurnHostImpl {
  /** 会话内部状态（同一引用，回合内实时读） */
  private readonly state: DiscussionSessionState;

  /** 广播回调（透传到事件总线） */
  private readonly onBroadcast: (evt: DiscussionEvent) => void;

  /** 构造注入状态与广播回调 */
  constructor(state: DiscussionSessionState, onBroadcast: (evt: DiscussionEvent) => void) {
    this.state = state;
    this.onBroadcast = onBroadcast;
  }

  /** 当前深度 */
  getDepth(): 1 | 2 | 3 {
    return this.state.depth;
  }

  /** 当前 Rail */
  getRail(): DiscussionRail {
    return this.state.rail;
  }

  /** 消息历史（回合内追加前的完整快照引用） */
  getMessages(): DiscussionMessage[] {
    return this.state.messages;
  }

  /** 追加消息 */
  addMessage(msg: DiscussionMessage): void {
    this.state.messages.push(msg);
  }

  /** 更新 Rail（回合末提取成功） */
  setRail(rail: DiscussionRail): void {
    this.state.rail = rail;
  }

  /** 事件广播（pending-change 拦截回写 state.pending 后透传，I1） */
  broadcast(evt: DiscussionEvent): void {
    if (evt.type === 'pending-change') {
      // info 同 id 幂等：变更检测重发同一 change 不重复覆盖状态
      if (this.state.pending?.id !== evt.change.id) {
        this.state.pending = evt.change;
      }
    }
    this.onBroadcast(evt);
  }

  /** TTS 队列 */
  getTtsQueue(): DiscussionTtsQueue {
    return this.state.ttsQueue;
  }

  /** 当前 TTS 世代 */
  getTtsEpoch(): number {
    return this.state.ttsEpoch;
  }

  /** 回合中止信号（打断时外部 abort） */
  getAbortSignal(): AbortSignal | undefined {
    return this.state.abortController?.signal;
  }
}
