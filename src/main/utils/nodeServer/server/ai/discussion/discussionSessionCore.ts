// info 语音讨论会话核心：状态机真相源 + 消息历史 + STT 接入 + VAD 打断裁决 + TTS/LLM 接线
// info 多会话 Map 持有内部状态；广播直接经 discussionEventBus.publish；deps 全可注入便于单测
import { randomUUID } from 'node:crypto';
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionEvent,
  DiscussionPhase,
  DiscussionSnapshot,
} from '../../../../../../shared/ide/discussionSettings';
import { runDiscussionTurn, type DiscussionTurnHost } from './chat';
import { defaultDiscussionTurnDeps } from './chatDeps';
import { discussionEventBus } from './discussionEventBus';
import { DiscussionTtsQueue } from './ttsQueue';
import { synthesizeSentence } from './ttsEngines';
import { transcribeSegment } from './sttEngines';
import { loadDiscussionVoiceSettings } from './discussionVoiceLoader';
import { DiscussionTurnHostImpl, type DiscussionSessionState } from './discussionSessionHost';
import { VadSlideWindow, YIELD_MS } from './discussionSessionVad';

/** 会话核心可注入依赖（全部可 mock） */
export interface DiscussionSessionDeps {
  /** STT 转写（默认 transcribeSegment） */
  transcribe?: typeof transcribeSegment;
  /** LLM 回合（默认 runDiscussionTurn） */
  runTurn?: typeof runDiscussionTurn;
  /** TTS 合成函数绑定（注入队列；默认按生效配置绑 synthesizeSentence） */
  synthesize?: (text: string) => Promise<{ audio: Buffer; mime: string }>;
  /** 墙钟（测试可注入固定时间源） */
  now?: () => number;
}

/** 会话指令响应 */
export interface SessionActionResult {
  /** 会话 id */
  sessionId: string;
  /** 指令后阶段 */
  phase: DiscussionPhase;
}

/** 生成会话 id（disc-<时间戳>-<随机串>） */
function generateSessionId(): string {
  return `disc-${Date.now()}-${randomUUID().slice(0, 6)}`;
}

/**
 * 语音讨论会话核心：状态机真相源 + 消息历史 + 打断裁决
 */
export class DiscussionSessionCore {
  /** 会话表（sessionId → 内部状态） */
  private readonly sessions = new Map<string, DiscussionSessionState>();

  /** 可注入依赖（缺省用真实现） */
  private readonly deps: Required<Omit<DiscussionSessionDeps, 'synthesize'>> & {
    /** TTS 合成绑定（start 时按生效配置构建队列） */
    synthesize: (text: string) => Promise<{ audio: Buffer; mime: string }>;
  };

  /** 构造：装配默认依赖（惰性读配置，start 时才取生效配置构建队列） */
  constructor(deps?: DiscussionSessionDeps) {
    this.deps = {
      transcribe: deps?.transcribe ?? transcribeSegment,
      runTurn: deps?.runTurn ?? runDiscussionTurn,
      now: deps?.now ?? Date.now,
      synthesize:
        deps?.synthesize ??
        ((text: string) => synthesizeSentence(text, loadDiscussionVoiceSettings().tts)),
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
      rail: { focus: '', rootQuestion: '未锁定', you: '', understanding: '', advice: '', persisted: false },
      pending: null,
      ttsEpoch: 0,
      ttsQueue: new DiscussionTtsQueue((evt) => this.publish(evt), this.deps.synthesize),
      abortController: null,
      brief: null,
    };
    this.sessions.set(sessionId, state);
    this.broadcastState(state);
    return { sessionId, phase: state.phase };
  }

  /** 按会话操作（end/depth/setMuted 便捷入口；未知会话抛错） */
  handleAction(
    action: 'end' | 'depth' | 'setMuted',
    payload: { sessionId?: string; depth?: DiscussionDepth; muted?: boolean },
  ): SessionActionResult {
    const sessionId = payload.sessionId;
    if (!sessionId) {
      throw new Error('缺少 sessionId');
    }
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new Error(`会话不存在: ${sessionId}`);
    }
    if (action === 'end') {
      void this.endSession(sessionId);
      return { sessionId, phase: this.sessions.get(sessionId)?.phase ?? state.phase };
    }
    if (action === 'depth') {
      if (!payload.depth) {
        throw new Error('depth 指令缺少 depth 参数');
      }
      state.depth = payload.depth;
      return { sessionId, phase: state.phase };
    }
    if (typeof payload.muted !== 'boolean') {
      throw new Error('setMuted 指令缺少 muted 参数');
    }
    this.setMuted(sessionId, payload.muted);
    return { sessionId, phase: state.phase };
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
      // info 转写异常：广播 asr-error 不抛出，回 listening
      this.publish({
        type: 'asr-error',
        segmentId,
        message: err instanceof Error ? err.message : String(err),
      });
      state.phase = 'listening';
      this.broadcastState(state);
      return;
    }
    // info 空文本（无效段）：直接回 listening，不入历史
    if (text.length === 0) {
      state.phase = 'listening';
      this.broadcastState(state);
      return;
    }
    // info 入历史 + 广播 message + asr-final
    state.messages.push({ id: segmentId, role: 'user', kind: 'text', text });
    this.publish({ type: 'message', message: state.messages[state.messages.length - 1]! });
    this.publish({ type: 'asr-final', segmentId, text });
    // info 置 agent-speaking（回合开始即播报态）并启动回合
    state.phase = 'agent-speaking';
    state.abortController = new AbortController();
    this.broadcastState(state);
    const host = this.buildHost(state);
    try {
      await this.deps.runTurn(host, { text }, defaultDiscussionTurnDeps);
    } catch {
      // info chat 内部已广播 llm-error；此处兜底不重复广播
    } finally {
      // info 打断/结束路径不覆盖新阶段（interrupted 已回 listening / endSession 已置 converging）
      if (state.phase === 'agent-speaking') {
        state.phase = 'listening';
        state.abortController = null;
        this.broadcastState(state);
      }
    }
  }

  /** 上行 VAD 能量帧（仅 agent-speaking 且未静音有效）；返回是否触发打断 */
  handleVadFrame(sessionId: string, level: number, ts: number): boolean {
    const state = this.sessions.get(sessionId);
    if (!state || state.phase !== 'agent-speaking' || state.muted) {
      return false;
    }
    // info 让位冷却期内忽略（放过 backchannel 短音）
    if (ts < this.vadYieldUntil(sessionId)) {
      return false;
    }
    const fired = this.vadWindow(sessionId).feed(level, ts);
    if (!fired) {
      return false;
    }
    this.interrupt(state);
    // info 触发后进入让位冷却
    this.yieldUntilMap.set(sessionId, ts + YIELD_MS);
    return true;
  }

  /** 调整麦克风静音（muted 时 VAD 上行无效） */
  setMuted(sessionId: string, muted: boolean): void {
    const state = this.sessions.get(sessionId);
    if (!state) {
      return;
    }
    state.muted = muted;
  }

  /** 确认根问题变更：accepted 时更新 rail.rootQuestion 并广播；找不到 changeId 静默忽略 */
  confirmPending(sessionId: string, changeId: string, accept: boolean): void {
    const state = this.sessions.get(sessionId);
    const pending = state?.pending;
    if (!state || !pending || pending.id !== changeId) {
      return;
    }
    pending.status = accept ? 'accepted' : 'rejected';
    this.publish({ type: 'pending-change', change: pending });
    if (accept) {
      state.rail = { ...state.rail, rootQuestion: pending.newQuestion };
      this.publish({ type: 'rail', rail: state.rail });
    }
  }

  /** 结束并收敛：置 converging → abort 在途回合 → 占位 Brief → brief-ready（Task 8 替换占位） */
  async endSession(sessionId: string): Promise<DesignBrief> {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new Error(`会话不存在: ${sessionId}`);
    }
    // info 幂等：已收敛完成返回同一 brief
    if (state.phase === 'brief-ready' && state.brief) {
      return state.brief;
    }
    state.phase = 'converging';
    // info abort 在途回合（converging 不再接受 VAD/段）
    state.abortController?.abort();
    state.ttsQueue.dispose();
    this.broadcastState(state);
    const brief: DesignBrief = {
      sessionId,
      markdown: '## Design Brief\n\n（收敛功能将在后续任务接入）',
      rootQuestion: state.rail.rootQuestion,
      changeCount: state.pending?.status === 'accepted' ? 1 : 0,
      injected: false,
      checkpointPath: '',
    };
    // info 让出微任务使 converging 态可被外部观察（Task 8 在此接入 generateBrief）
    await Promise.resolve();
    state.brief = brief;
    state.phase = 'brief-ready';
    this.publish({ type: 'brief-ready', brief });
    this.broadcastState(state);
    return brief;
  }

  /** 当前快照（SSE 首帧全量） */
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
      rail: state.rail,
      pending: state.pending,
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
    return Boolean(state) && state!.phase !== 'brief-ready' && state!.phase !== 'closed';
  }

  /** 打断当前回合：世代递增 + abort + interrupted 广播 + 回 listening */
  private interrupt(state: DiscussionSessionState): void {
    state.ttsEpoch = state.ttsQueue.bumpEpoch();
    state.abortController?.abort();
    this.publish({ type: 'interrupted', epoch: state.ttsEpoch });
    if (state.phase === 'agent-speaking') {
      state.phase = 'listening';
      this.broadcastState(state);
    }
  }

  /** 构建回合宿主（chat.ts DiscussionTurnHost 形状适配） */
  private buildHost(state: DiscussionSessionState): DiscussionTurnHost {
    return new DiscussionTurnHostImpl(state, (evt) => this.publish(evt));
  }

  /** VAD 滑窗（每会话一个，惰性创建） */
  private vadWindow(sessionId: string): VadSlideWindow {
    let win = this.vadWindows.get(sessionId);
    if (!win) {
      win = new VadSlideWindow();
      this.vadWindows.set(sessionId, win);
    }
    return win;
  }

  /** 读让位冷却截止时间（无记录为 0） */
  private vadYieldUntil(sessionId: string): number {
    return this.yieldUntilMap.get(sessionId) ?? 0;
  }

  /** VAD 滑窗表（sessionId → 滑窗） */
  private readonly vadWindows = new Map<string, VadSlideWindow>();

  /** 让位冷却截止表（sessionId → 截止时间戳） */
  private readonly yieldUntilMap = new Map<string, number>();

  /** 广播会话 state 事件（phase + elapsedSec） */
  private broadcastState(state: DiscussionSessionState): void {
    this.publish({ type: 'state', phase: state.phase, elapsedSec: this.elapsedSec(state) });
  }

  /** 计算会话已过秒数 */
  private elapsedSec(state: DiscussionSessionState): number {
    return Math.floor((this.deps.now() - state.startedAt) / 1000);
  }

  /** 事件广播到总线 */
  private publish(evt: DiscussionEvent): void {
    discussionEventBus.publish(evt);
  }
}

/** 模块级单例（路由层 Task 9 直接取用） */
export const discussionSessionCore = new DiscussionSessionCore();
