// info 语音讨论会话核心：状态机真相源 + 消息历史 + STT/VAD/TTS/LLM 接线；动作层拆至 discussionSessionActions.ts
import { randomUUID } from 'node:crypto';
import type { DesignBrief, DiscussionDepth, DiscussionSnapshot } from '../../../../../../shared/ide/discussionSettings';
import { UNLOCKED_ROOT_QUESTION } from '../../../../../../shared/ide/discussionSettings';
import { runDiscussionTurn, type DiscussionTurnHost } from './chat';
import { defaultDiscussionTurnDeps } from './chatDeps';
import { discussionEventBus } from './discussionEventBus';
import { DiscussionTtsQueue } from './ttsQueue';
import { synthesizeSentence } from './ttsEngines';
import { transcribeSegment } from './sttEngines';
import { loadDiscussionVoiceSettings } from './discussionVoiceLoader';
import { DiscussionTurnHostImpl, type DiscussionSessionState } from './discussionSessionHost';
import { VadSlideWindow, YIELD_MS } from './discussionSessionVad';
import { isBackchannel } from '../../../../../../shared/ide/discussionBackchannel';
import { confirmSessionPending, endSession, handleSessionAction, handleSessionAttachment, interruptSession, type SessionActionContext, type SessionActionResult } from './discussionSessionActions';

/** 会话核心可注入依赖（全部可 mock；synthesize 默认按生效配置绑 synthesizeSentence） */
export interface DiscussionSessionDeps {
  /** STT 转写（默认 transcribeSegment） */
  transcribe?: typeof transcribeSegment;
  /** LLM 回合（默认 runDiscussionTurn） */
  runTurn?: typeof runDiscussionTurn;
  /** TTS 合成函数绑定（注入队列） */
  synthesize?: (text: string) => Promise<{ audio: Buffer; mime: string }>;
  /** 墙钟（测试可注入固定时间源） */
  now?: () => number;
}

/** VAD 上行携带的渲染层最近转写信息（backchannel 让位裁决用） */
export interface VadLastTextInfo {
  /** 最近一次 asr-final 文本 */
  lastText: string;
  /** 该文本产生时间戳（毫秒） */
  lastTextTs: number;
}

/** backchannel 让位窗口（毫秒）：最近转写为短应答且距今小于该值时 VAD 不打断 */
export const BACKCHANNEL_WINDOW_MS = 3000;
/** 生成会话 id（disc-<时间戳>-<随机串>） */
function generateSessionId(): string {
  return `disc-${Date.now()}-${randomUUID().slice(0, 6)}`;
}
/**
 * 语音讨论会话核心：状态机真相源 + 消息历史 + 打断裁决（动作层拆至 discussionSessionActions）
 */
export class DiscussionSessionCore {
  /** 会话表（sessionId → 内部状态） */
  private readonly sessions = new Map<string, DiscussionSessionState>();
  /** 可注入依赖（缺省用真实现；synthesize 在 start 时按生效配置绑定） */
  private readonly deps: Required<Omit<DiscussionSessionDeps, 'synthesize'>> & {
    /** TTS 合成绑定（start 时按生效配置构建队列） */
    synthesize: (text: string) => Promise<{ audio: Buffer; mime: string }>;
  };
  /** 动作层上下文（会话表 + 广播回调装配一次） */
  private readonly actionCtx: SessionActionContext;
  /** 构造：装配默认依赖（惰性读配置，start 时才取生效配置构建队列） */
  constructor(deps?: DiscussionSessionDeps) {
    this.deps = {
      transcribe: deps?.transcribe ?? transcribeSegment,
      runTurn: deps?.runTurn ?? runDiscussionTurn,
      now: deps?.now ?? Date.now,
      synthesize: deps?.synthesize ?? ((text) => synthesizeSentence(text, loadDiscussionVoiceSettings().tts)),
    };
    this.actionCtx = {
      sessions: this.sessions,
      publish: (evt, sessionId) => discussionEventBus.publish(sessionId === undefined ? evt : { ...evt, sessionId }),
      broadcastState: (state) => this.broadcastState(state),
      onSessionClosed: (sessionId) => this.clearVadEntries(sessionId),
    };
  }
  /** 开始新会话：按当前生效配置构建 TTS 队列，置 listening 并广播 */
  start(): SessionActionResult {
    const sessionId = generateSessionId();
    const state: DiscussionSessionState = {
      sessionId,
      phase: 'listening',
      depth: 2,
      muted: false,
      startedAt: this.deps.now(),
      messages: [],
      rail: { focus: '', rootQuestion: UNLOCKED_ROOT_QUESTION, you: '', understanding: '', advice: '', persisted: false },
      pending: null,
      ttsEpoch: 0,
      ttsQueue: new DiscussionTtsQueue((evt) => discussionEventBus.publish({ ...evt, sessionId }), this.deps.synthesize),
      abortController: null,
      brief: null,
    };
    this.sessions.set(sessionId, state);
    this.broadcastState(state);
    return { sessionId, phase: state.phase };
  }
  /** 按会话操作（end/depth/setMuted 指令分派，逻辑在动作层） */
  handleAction(
    action: 'end' | 'depth' | 'setMuted',
    payload: { sessionId?: string; depth?: DiscussionDepth; muted?: boolean },
  ): SessionActionResult {
    return handleSessionAction(this.actionCtx, action, payload);
  }
  /** 上行一段音频：转写 → 入历史 → 跑 LLM 回合（非 listening/静音时忽略） */
  async handleSegment(sessionId: string, segmentId: string, audioBase64: string): Promise<void> {
    const state = this.sessions.get(sessionId);
    if (!state || state.phase !== 'listening' || state.muted) {
      return;
    }
    // info 置 finalizing + 广播
    state.phase = 'finalizing';
    this.broadcastState(state);
    let text = '';
    try {
      const result = await this.deps.transcribe({
        audioBase64,
        stt: loadDiscussionVoiceSettings().stt,
        audioBuffer: Buffer.from(audioBase64, 'base64'),
      });
      text = result.text.trim();
    } catch (err) {
      // info 转写异常：广播 asr-error 不抛出；endSession 已介入则不复活会话
      discussionEventBus.publish({ type: 'asr-error', segmentId, message: err instanceof Error ? err.message : String(err), sessionId });
      if (state.phase === 'finalizing') {
        state.phase = 'listening';
        this.broadcastState(state);
      }
      return;
    }
    if (state.phase !== 'finalizing') {
      // info 竞态守卫：转写挂起期间 endSession 已介入则本回合作废不复活
      return;
    }
    // info 空文本（无效段）：直接回 listening，不入历史
    if (text.length === 0) {
      state.phase = 'listening';
      this.broadcastState(state);
      return;
    }
    // info 入历史 + 广播 message + asr-final（C1：核心为历史唯一写入方，chat 去重跳过不会重复）
    state.messages.push({ id: segmentId, role: 'user', kind: 'text', text, createdAt: this.deps.now() });
    discussionEventBus.publish({ type: 'message', message: state.messages[state.messages.length - 1]!, sessionId });
    discussionEventBus.publish({ type: 'asr-final', segmentId, text, sessionId });
    // info 置 agent-speaking（回合开始即播报态）并启动回合
    state.phase = 'agent-speaking';
    state.abortController = new AbortController();
    this.broadcastState(state);
    try {
      await this.deps.runTurn(this.buildHost(state), { text }, defaultDiscussionTurnDeps);
    } catch {
      // info chat 内部已广播 llm-error；此处兜底不重复广播
    } finally {
      // info 打断/结束不覆盖新阶段；endSession 已接管则不回写
      if (state.phase === 'agent-speaking') {
        state.phase = 'listening';
        state.abortController = null;
        this.broadcastState(state);
      }
    }
  }
  /** 上行 VAD 能量帧（仅 agent-speaking 且未静音有效）；返回是否触发打断 */
  handleVadFrame(sessionId: string, level: number, ts: number, lastTextInfo?: VadLastTextInfo): boolean {
    const state = this.sessions.get(sessionId);
    if (!state || state.phase !== 'agent-speaking' || state.muted || ts < this.vadYieldUntil(sessionId)) {
      return false;
    }
    if (!this.vadWindow(sessionId).feed(level, ts)) {
      return false;
    }
    // info M7 backchannel 让位：触发前若最近转写为短应答（嗯/对/好等）且距今 <3s，视为哼声附和不打断并进入让位冷却
    if (lastTextInfo && this.isRecentBackchannel(ts, lastTextInfo)) {
      this.yieldUntilMap.set(sessionId, ts + YIELD_MS);
      this.vadWindow(sessionId).reset();
      return false;
    }
    interruptSession(this.actionCtx, state);
    // info 触发后进入让位冷却
    this.yieldUntilMap.set(sessionId, ts + YIELD_MS);
    return true;
  }

  /** 是否为 3s 窗口内的短应答让位帧（让位词 + 距该文本产生 <3s） */
  private isRecentBackchannel(ts: number, info: VadLastTextInfo): boolean {
    return info.lastText.length > 0 && isBackchannel(info.lastText) && ts - info.lastTextTs < BACKCHANNEL_WINDOW_MS;
  }
  /** 调整麦克风静音（muted 时 VAD 上行无效） */
  setMuted(sessionId: string, muted: boolean): void {
    const state = this.sessions.get(sessionId);
    if (state) {
      state.muted = muted;
    }
  }
  /** 确认根问题变更（逻辑在动作层） */
  confirmPending(sessionId: string, changeId: string, accept: boolean): void {
    confirmSessionPending(this.actionCtx, sessionId, changeId, accept);
  }
  /** 结束并收敛（幂等复用逻辑在动作层） */
  endSession(sessionId: string): Promise<DesignBrief> {
    return endSession(this.actionCtx, sessionId);
  }
  /** 当前快照（SSE 首帧全量；rail/pending 浅拷贝防误改） */
  getSnapshot(sessionId: string): DiscussionSnapshot {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new Error(`会话不存在: ${sessionId}`);
    }
    let modelLabel = '';
    try {
      modelLabel = defaultDiscussionTurnDeps.getModelLabel?.() ?? '';
    } catch {
      // info 模型解析失败给空串（Rail 芯片只读展示）
    }
    return {
      sessionId: state.sessionId,
      phase: state.phase,
      depth: state.depth,
      elapsedSec: Math.floor((this.deps.now() - state.startedAt) / 1000),
      messages: [...state.messages],
      rail: { ...state.rail },
      pending: state.pending ? { ...state.pending } : null,
      epoch: state.ttsEpoch,
      ttsEpoch: state.ttsEpoch,
      brief: state.brief,
      muted: state.muted,
      modelLabel,
    };
  }
  /** 会话是否活跃（brief-ready/closed 视为不活跃） */
  isActive(sessionId: string): boolean {
    const state = this.sessions.get(sessionId);
    if (!state) {
      return false;
    }
    return state.phase !== 'brief-ready' && state.phase !== 'closed';
  }
  /** 最近活跃会话快照（resume 端点用；无活跃会话返回 null） */
  getLatestActiveSnapshot(): DiscussionSnapshot | null {
    for (const state of this.sessions.values()) {
      if (state.phase !== 'brief-ready' && state.phase !== 'closed') {
        return this.getSnapshot(state.sessionId);
      }
    }
    return null;
  }
  /** 构建回合宿主（chat.ts DiscussionTurnHost 形状适配；pending-change 由宿主拦截回写；广播注入归属 sessionId） */
  private buildHost(state: DiscussionSessionState): DiscussionTurnHost {
    return new DiscussionTurnHostImpl(state, (evt) => discussionEventBus.publish({ ...evt, sessionId: state.sessionId }));
  }
  /** 清理会话的 VAD 滑窗与让位冷却表项（收敛完成时调用，M1） */
  private clearVadEntries(sessionId: string): void {
    this.vadWindows.get(sessionId)?.reset();
    this.vadWindows.delete(sessionId);
    this.yieldUntilMap.delete(sessionId);
  }
  /** 读让位冷却截止时间（无记录为 0） */
  private vadYieldUntil(sessionId: string): number {
    return this.yieldUntilMap.get(sessionId) ?? 0;
  }
  /** VAD 滑窗（每会话一个，惰性创建） */
  private vadWindow(sessionId: string): VadSlideWindow {
    const win = this.vadWindows.get(sessionId) ?? new VadSlideWindow();
    this.vadWindows.set(sessionId, win);
    return win;
  }
  /** VAD 滑窗表（sessionId → 滑窗） */
  private readonly vadWindows = new Map<string, VadSlideWindow>();
  /** 让位冷却截止表（sessionId → 截止时间戳） */
  private readonly yieldUntilMap = new Map<string, number>();
  /** 广播会话 state 事件（phase + elapsedSec；归属取 state.sessionId） */
  private broadcastState(state: DiscussionSessionState): void {
    discussionEventBus.publish({ type: 'state', phase: state.phase, elapsedSec: Math.floor((this.deps.now() - state.startedAt) / 1000), sessionId: state.sessionId });
  }
  /** 上行附件：file 消息入历史并触发 LLM 回合（仅 listening 有效；逻辑在动作层） */
  handleAttachment(sessionId: string, name: string, content: string): void {
    void handleSessionAttachment({ ...this.actionCtx, runTurn: this.deps.runTurn, now: this.deps.now }, sessionId, name, content);
  }
}
export const discussionSessionCore = new DiscussionSessionCore();
