// info 语音讨论会话核心：状态机 + 消息字幕流镜像 + STT/VAD/TTS 接线；动作层拆至 discussionSessionActions.ts
// info 线程桥模式：LLM 回合发入主对话 agent 线程（全量工具可用），本核心只管语音壳层域（阶段/Rail/TTS/打断）
import { randomUUID } from 'node:crypto';
import type { DesignBrief, DiscussionDepth, DiscussionSnapshot } from '../../../../../../shared/ide/discussionSettings';
import { UNLOCKED_ROOT_QUESTION } from '../../../../../../shared/ide/discussionSettings';
import { discussionEventBus } from './discussionEventBus';
import { DiscussionTtsQueue } from './ttsQueue';
import { synthesizeSentence } from './ttsEngines';
import { transcribeSegment } from './sttEngines';
import { loadDiscussionVoiceSettings } from './discussionVoiceLoader';
import { defaultDiscussionTurnDeps } from './chatDeps';
import { createThreadBridge, type DiscussionThreadBridgeDeps } from './discussionThreadBridge';
import type { DiscussionSessionState } from './discussionSessionHost';
import { VadSlideWindow, VadConfirmGate, VAD_OPEN_LEVEL } from './discussionSessionVad';
import { judgeVadInterruption, confirmSessionPending, endSession, handleSessionAction, handleSessionAttachment, latestResumeTarget, pruneSessions, removeDiscussion, resumeSession, resumeTargetOf, runSegmentTurn, type SessionActionContext, type SessionActionResult } from './discussionSessionActions';

/** 会话核心可注入依赖（全部可 mock；synthesize 默认按生效配置绑 synthesizeSentence） */
export interface DiscussionSessionDeps {
  /** STT 转写（默认 transcribeSegment） */
  transcribe?: typeof transcribeSegment;
  /** 墙钟（测试可注入固定时间源） */
  now?: () => number;
  /** TTS 合成函数绑定（注入队列） */
  synthesize?: (text: string) => Promise<{ audio: Buffer; mime: string }>;
  /** 线程桥工厂依赖（测试注入 mock runAction/subscribe；缺省真实现连主对话 agent） */
  bridgeDeps?: DiscussionThreadBridgeDeps;
  /** 发起窗口 id（start 时由端点透传；线程桥 chat:send 归属用） */
  yunaWinId?: string;
}

/** VAD 上行携带的渲染层最近转写信息（backchannel 让位裁决用） */
export interface VadLastTextInfo {
  /** 最近一次 asr-final 文本 */
  lastText: string;
  /** 该文本产生时间戳（毫秒） */
  lastTextTs: number;
}

/** 生成会话 id（disc-<时间戳>-<随机串>） */
function generateSessionId(): string {
  return `disc-${Date.now()}-${randomUUID().slice(0, 6)}`;
}
/**
 * 语音讨论会话核心：状态机 + 字幕流镜像 + 打断裁决（动作层拆至 discussionSessionActions）
 */
export class DiscussionSessionCore {
  /** 会话表（sessionId → 内部状态） */
  private readonly sessions = new Map<string, DiscussionSessionState>();
  /** 可注入依赖（缺省用真实现；synthesize 在 start 时按生效配置绑定） */
  private readonly deps: Required<Omit<DiscussionSessionDeps, 'synthesize' | 'bridgeDeps'>> & {
    /** TTS 合成绑定（start 时按生效配置构建队列） */
    synthesize: (text: string) => Promise<{ audio: Buffer; mime: string }>;
    /** 线程桥工厂依赖（可选；缺省真实现连主对话 agent） */
    bridgeDeps?: DiscussionThreadBridgeDeps;
  };
  /** 动作层上下文（会话表 + 广播回调装配一次） */
  private readonly actionCtx: SessionActionContext;
  /** 构造：装配默认依赖（惰性读配置，start 时才取生效配置构建队列） */
  constructor(deps?: DiscussionSessionDeps) {
    this.deps = {
      transcribe: deps?.transcribe ?? transcribeSegment,
      now: deps?.now ?? Date.now,
      yunaWinId: deps?.yunaWinId ?? '',
      synthesize: deps?.synthesize ?? ((text) => synthesizeSentence(text, loadDiscussionVoiceSettings().tts)),
      ...(deps?.bridgeDeps ? { bridgeDeps: deps.bridgeDeps } : {}),
    };
    this.actionCtx = {
      sessions: this.sessions,
      publish: (evt, sessionId) => discussionEventBus.publish(sessionId === undefined ? evt : { ...evt, sessionId }),
      broadcastState: (state) => this.broadcastState(state),
      onSessionClosed: (sessionId) => this.clearVadEntries(sessionId),
    };
  }
  /** 开始新会话：异步建主对话线程桥（失败回落纯壳层模式：STT/字幕可用，回合派发降级报错），先同步回快照 */
  start(yunaWinId?: string): SessionActionResult {
    const sessionId = generateSessionId();
    const state: DiscussionSessionState = {
      sessionId,
      phase: 'listening',
      depth: 2,
      muted: false,
      moderatorOn: false,
      interruptOn: true,
      moderatorRoster: [],
      startedAt: this.deps.now(),
      bridge: null,
      messages: [],
      rail: { focus: '', rootQuestion: UNLOCKED_ROOT_QUESTION, you: '', understanding: '', advice: '', persisted: false },
      pending: null,
      ttsEpoch: 0,
      ttsQueue: new DiscussionTtsQueue((evt) => discussionEventBus.publish({ ...evt, sessionId }), this.deps.synthesize),
      abortController: null,
      turnSeq: 0,
      brief: null,
    };
    this.sessions.set(sessionId, state);
    const winId = yunaWinId ?? this.deps.yunaWinId;
    // info 测试同步伪桥：跳过异步建桥直接回填（规避 handleSegment 早于桥就绪的时序）
    const syncBridge = this.deps.bridgeDeps?.createBridgeSync?.(winId, state.depth);
    if (syncBridge) {
      state.bridge = syncBridge;
    } else {
      // info 异步建桥：成功回填 state.bridge；失败广播 error 且会话保持（壳层降级，用户可 X 关闭重开）
      void createThreadBridge(winId, state.depth, this.deps.bridgeDeps)
        .then((bridge) => {
          state.bridge = bridge;
        })
        .catch((err) => {
          discussionEventBus.publish({
            type: 'error',
            code: 'thread-bridge-failed',
            message: err instanceof Error ? err.message : String(err),
            sessionId,
          });
        });
    }
    // info M1：入表后淘汰超限最老非活跃会话（新会话自身为 listening 活跃态不受影响）
    pruneSessions(this.actionCtx);
    this.broadcastState(state);
    return { sessionId, phase: state.phase };
  }
  /** 按会话操作（end/finish/cancel/depth/setMuted/setModerator/setInterrupt 指令分派，逻辑在动作层） */
  handleAction(
    action: 'end' | 'finish' | 'cancel' | 'depth' | 'setMuted' | 'setModerator' | 'setInterrupt',
    payload: { sessionId?: string; depth?: DiscussionDepth; muted?: boolean; moderatorOn?: boolean; interruptOn?: boolean },
  ): SessionActionResult {
    return handleSessionAction(this.actionCtx, action, payload);
  }
  /** 主持人模式开关（语义糖：透传 handleAction('setModerator')） */
  setModerator(sessionId: string, moderatorOn: boolean): SessionActionResult {
    return this.handleAction('setModerator', { sessionId, moderatorOn });
  }
  /** 发言即打断开关（语义糖：透传 handleAction('setInterrupt')） */
  setInterrupt(sessionId: string, interruptOn: boolean): SessionActionResult {
    return this.handleAction('setInterrupt', { sessionId, interruptOn });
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
    // info 入历史 + 广播 message + asr-final（字幕流镜像；线程历史由 chat:send 落库）
    state.messages.push({ id: segmentId, role: 'user', kind: 'text', text, createdAt: this.deps.now() });
    discussionEventBus.publish({ type: 'message', message: state.messages[state.messages.length - 1]!, sessionId });
    discussionEventBus.publish({ type: 'asr-final', segmentId, text, sessionId });
    // info 桥未就绪（线程创建仍在途/失败）：报错回 listening（用户重说或重开）
    if (!state.bridge) {
      discussionEventBus.publish({ type: 'error', code: 'thread-not-ready', message: '讨论线程尚未就绪，请稍后重说', sessionId });
      state.phase = 'listening';
      this.broadcastState(state);
      return;
    }
    // info 置 agent-speaking（回合开始即播报态）并启动回合（回合运行与收尾在动作层）
    state.phase = 'agent-speaking';
    // info 发言段边界：残句计数按本回合清零（打断截断归属不跨回合累计）
    state.ttsQueue.beginSpeech();
    // info 回合所有权递增：旧回合收尾凭序号比对弃权
    state.turnSeq += 1;
    state.abortController = new AbortController();
    this.broadcastState(state);
    await runSegmentTurn(this.actionCtx, state, { text });
  }
  /** 上行 VAD 能量帧（仅 agent-speaking、未静音且发言即打断开启有效）；返回是否触发打断（两段式：滑窗预判 arm + 确认门放行后才裁决） */
  handleVadFrame(sessionId: string, level: number, ts: number, lastTextInfo?: VadLastTextInfo): boolean {
    const state = this.sessions.get(sessionId);
    if (!state || state.phase !== 'agent-speaking' || state.muted || !state.interruptOn || ts < this.vadYieldUntil(sessionId)) {
      return false;
    }
    // info 第一段预判：滑窗达标只进入确认态（不直接打断，抗短促噪声）
    if (this.vadWindow(sessionId).feed(level, ts)) {
      this.confirmGate(sessionId).arm();
    }
    // info 第二段确认：确认态下逐帧喂门（冷帧也喂以维持冷隙判定），累计 hot 时长达标才进裁决
    if (!this.confirmGate(sessionId).feed(level >= VAD_OPEN_LEVEL, ts)) {
      return false;
    }
    return judgeVadInterruption(this.actionCtx, state, sessionId, ts, lastTextInfo, {
      yieldUntil: (id, until) => this.yieldUntilMap.set(id, until),
      resetWindow: () => this.vadWindow(sessionId).reset(),
    });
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
      // info 线程桥模式：模型标签走主对话 agent 同口径解析（经 chatDeps getter；与主对话 Rail 芯片一致）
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
      brief: state.brief,
      muted: state.muted,
      moderatorOn: state.moderatorOn,
      interruptOn: state.interruptOn,
      ...(state.moderatorRoster.length > 0
        ? {
            moderatorRoster: state.moderatorRoster.map((item) => ({
              speaker: { ...item.speaker },
              status: item.status,
            })),
          }
        : {}),
      modelLabel,
    };
  }
  /** 会话是否可恢复（brief-ready 可恢复供继续讨论；closed 不活跃） */
  isActive(sessionId: string): boolean {
    return resumeTargetOf(this.sessions, sessionId) !== null;
  }
  /** 最近可恢复会话快照（resume 端点用；brief-ready 亦返回，无则 null） */
  getLatestActiveSnapshot(): DiscussionSnapshot | null {
    const state = latestResumeTarget(this.sessions);
    return state ? this.getSnapshot(state.sessionId) : null;
  }
  /** 恢复会话（I3：brief-ready 会话回 listening 继续讨论，历史与 brief 保留；逻辑在动作层） */
  resumeSession(sessionId: string): SessionActionResult {
    return resumeSession(this.actionCtx, sessionId);
  }
  /** 彻底移除讨论（卡片删除：会话 + 检查点文件，不可恢复；逻辑在动作层） */
  removeSession(sessionId: string): Promise<void> {
    return removeDiscussion(this.actionCtx, sessionId);
  }
  /** 清理会话的 VAD 滑窗、确认门与让位冷却表项（收敛完成时调用，M1） */
  private clearVadEntries(sessionId: string): void {
    this.vadWindows.get(sessionId)?.reset();
    this.vadWindows.delete(sessionId);
    this.vadConfirmGates.get(sessionId)?.reset();
    this.vadConfirmGates.delete(sessionId);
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
  /** VAD 打断确认门（每会话一个，惰性创建） */
  private confirmGate(sessionId: string): VadConfirmGate {
    const gate = this.vadConfirmGates.get(sessionId) ?? new VadConfirmGate();
    this.vadConfirmGates.set(sessionId, gate);
    return gate;
  }
  /** VAD 滑窗表（sessionId → 滑窗） */
  private readonly vadWindows = new Map<string, VadSlideWindow>();
  /** VAD 打断确认门表（sessionId → 确认门） */
  private readonly vadConfirmGates = new Map<string, VadConfirmGate>();
  /** 让位冷却截止表（sessionId → 截止时间戳） */
  private readonly yieldUntilMap = new Map<string, number>();
  /** 广播会话 state 事件（phase + elapsedSec；归属取 state.sessionId） */
  private broadcastState(state: DiscussionSessionState): void {
    discussionEventBus.publish({ type: 'state', phase: state.phase, elapsedSec: Math.floor((this.deps.now() - state.startedAt) / 1000), sessionId: state.sessionId });
  }
  /** 上行附件：file 消息入历史并触发主对话 agent 回合（仅 listening 有效；逻辑在动作层） */
  handleAttachment(sessionId: string, name: string, content: string): void {
    void handleSessionAttachment({ ...this.actionCtx, now: this.deps.now }, sessionId, name, content);
  }
}
export const discussionSessionCore = new DiscussionSessionCore();
