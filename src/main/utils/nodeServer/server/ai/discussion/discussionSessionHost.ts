// info 语音讨论会话核心内部状态：DiscussionTurnHost 适配（线程桥模式）
// info 消息历史/工具执行/上下文由主对话线程承载（真相源），本状态只保留语音壳层域（阶段/Rail/TTS/打断）
import type {
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
  DiscussionRail,
  ModeratorParticipant,
  PendingFrameChange,
  DesignBrief,
} from '../../../../../../shared/ide/discussionSettings';
import type { DiscussionTtsQueue } from './ttsQueue';
import type { DiscussionThreadBridge } from './discussionThreadBridge';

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
  /** 主持人模式开关（默认 false；下一轮起生效，不影响当前在途回合） */
  moderatorOn: boolean;
  /** 发言即打断开关（默认 true；关闭时 VAD 上行不触发挥断，用户发言排队到回合结束再识别） */
  interruptOn: boolean;
  /** 本轮主持人/专家状态（主持人固定第一项，空数组表示未开始） */
  moderatorRoster: ModeratorParticipant[];
  /** 创建墙钟（毫秒） */
  startedAt: number;
  /** 主对话线程桥（消息历史与工具执行真相源） */
  bridge: DiscussionThreadBridge | null;
  /** 消息历史（字幕流镜像：从线程事件归约，供快照/检查点/收敛上下文） */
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
  /** 回合所有权序号（每回合启动递增；收尾凭快照比对，防旧回合收尾覆盖新回合状态） */
  turnSeq: number;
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
