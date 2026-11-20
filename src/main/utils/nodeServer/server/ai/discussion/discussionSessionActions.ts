// info 语音讨论会话动作层：指令分派 / pending 确认 / 收敛 / VAD 打断（自核心拆分，保持核心 ≤250 行）
// info 经 SessionActionContext 注入会话表与广播回调，核心类只保留状态机主流程（handleSegment/VAD 上行/快照）
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
} from '../../../../../../shared/ide/discussionSettings';
import { isBackchannel } from '../../../../../../shared/ide/discussionBackchannel';
import { DiscussionTurnHostImpl, type DiscussionSessionState } from './discussionSessionHost';
import type { runDiscussionTurn } from './chat';
import { defaultDiscussionTurnDeps } from './chatDeps';
import { generateBrief } from './brief';
import { writeCheckpoint } from './checkpoint';
import { YIELD_MS } from './discussionSessionVad';

/** backchannel 让位窗口（毫秒）：最近转写为短应答且距今小于该值时 VAD 不打断（自核心迁入动作层） */
export const BACKCHANNEL_WINDOW_MS = 3000;

/** 会话指令响应 */
export interface SessionActionResult {
  /** 会话 id */
  sessionId: string;
  /** 指令后阶段 */
  phase: DiscussionPhase;
}

/** 动作层上下文：核心持有的会话表与广播回调（每次动作调用装配） */
export interface SessionActionContext {
  /** 会话表（sessionId → 内部状态） */
  sessions: Map<string, DiscussionSessionState>;
  /** 事件广播（透传核心统一注入归属 sessionId 的入口） */
  publish: (evt: DiscussionEvent, sessionId?: string) => void;
  /** 会话 state 广播（phase + elapsedSec） */
  broadcastState: (state: DiscussionSessionState) => void;
  /** 会话收敛完成后的资源清理（VAD 滑窗/让位冷却表项） */
  onSessionClosed?: (sessionId: string) => void;
}

/** 在途收敛表（state → 收敛 promise）：converging 中重复 end 复用首次收敛（M2 幂等） */
const convergingInflight = new WeakMap<DiscussionSessionState, Promise<DesignBrief>>();

/** 按会话操作（end/depth/setMuted 指令分派；未知会话抛错） */
export function handleSessionAction(
  ctx: SessionActionContext,
  action: 'end' | 'depth' | 'setMuted',
  payload: { sessionId?: string; depth?: DiscussionDepth; muted?: boolean },
): SessionActionResult {
  const sessionId = payload.sessionId;
  if (!sessionId) {
    throw new Error('缺少 sessionId');
  }
  const state = ctx.sessions.get(sessionId);
  if (!state) {
    throw new Error(`会话不存在: ${sessionId}`);
  }
  if (action === 'end') {
    void endSession(ctx, sessionId);
    return { sessionId, phase: ctx.sessions.get(sessionId)?.phase ?? state.phase };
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
  state.muted = payload.muted;
  return { sessionId, phase: state.phase };
}

/** 确认根问题变更：accepted 时更新 rail.rootQuestion 并广播；找不到 changeId 静默忽略 */
export function confirmSessionPending(
  ctx: SessionActionContext,
  sessionId: string,
  changeId: string,
  accept: boolean,
): void {
  const state = ctx.sessions.get(sessionId);
  const pending = state?.pending;
  if (!state || !pending || pending.id !== changeId) {
    return;
  }
  pending.status = accept ? 'accepted' : 'rejected';
  ctx.publish({ type: 'pending-change', change: pending }, sessionId);
  if (accept) {
    state.rail = { ...state.rail, rootQuestion: pending.newQuestion };
    ctx.publish({ type: 'rail', rail: state.rail }, sessionId);
  }
}

/** 结束并收敛入口：幂等复用（brief-ready 返回既有 brief；converging 在途复用首次收敛，M2） */
export async function endSession(ctx: SessionActionContext, sessionId: string): Promise<DesignBrief> {
  const state = ctx.sessions.get(sessionId);
  if (!state) {
    throw new Error(`会话不存在: ${sessionId}`);
  }
  // info 幂等：已收敛完成返回同一 brief
  if (state.phase === 'brief-ready' && state.brief) {
    return state.brief;
  }
  // info M2：converging 进行中的重复 end 复用首次收敛，不重复落 brief-ready
  const inFlight = convergingInflight.get(state);
  if (inFlight) {
    return inFlight;
  }
  const promise = runConverging(ctx, sessionId, state);
  convergingInflight.set(state, promise);
  try {
    return await promise;
  } finally {
    convergingInflight.delete(state);
  }
}

/** 收敛主流程：置 converging → abort 在途回合 → 真实收敛（generateBrief + writeCheckpoint）→ brief-ready */
async function runConverging(
  ctx: SessionActionContext,
  sessionId: string,
  state: DiscussionSessionState,
): Promise<DesignBrief> {
  state.phase = 'converging';
  // info abort 在途回合（converging 不再接受 VAD/段）
  state.abortController?.abort();
  state.ttsQueue.dispose();
  ctx.broadcastState(state);
  const elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
  const brief = await generateBrief({
    sessionId,
    depth: state.depth,
    elapsedSec,
    messages: [...state.messages],
    rail: state.rail,
    changeCount: state.pending?.status === 'accepted' ? 1 : 0,
  });
  // info 检查点落盘：失败仅广播 error（与 tts 无关，code 'checkpoint-error'）记录，不阻塞 brief-ready
  try {
    const checkpoint = await writeCheckpoint({
      sessionId,
      brief,
      messages: state.messages,
      rail: state.rail,
      depth: state.depth,
      elapsedSec,
    });
    brief.checkpointPath = checkpoint.dir;
  } catch (err) {
    ctx.publish(
      {
        type: 'error',
        code: 'checkpoint-error',
        message: err instanceof Error ? err.message : String(err),
      },
      sessionId,
    );
    brief.checkpointPath = '';
  }
  state.brief = brief;
  state.phase = 'brief-ready';
  // info M1：收敛完成后清理该会话的 VAD 滑窗与让位冷却表项
  ctx.onSessionClosed?.(sessionId);
  ctx.publish({ type: 'brief-ready', brief }, sessionId);
  ctx.broadcastState(state);
  return brief;
}

/** VAD 打断裁决副作用（让位冷却写入 / 滑窗重置由核心私有表承接） */
export interface VadJudgeEffects {
  /** 写让位冷却截止时间 */
  yieldUntil: (sessionId: string, until: number) => void;
  /** 重置会话 VAD 滑窗 */
  resetWindow: () => void;
}

/** VAD 窗口达标后的裁决：M7 backchannel 让位（短应答 3s 窗口内不打断进冷却）或执行打断（进入冷却） */
export function judgeVadInterruption(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  sessionId: string,
  ts: number,
  lastTextInfo: { lastText: string; lastTextTs: number } | undefined,
  effects: VadJudgeEffects,
): boolean {
  // info M7 backchannel 让位：触发前若最近转写为短应答（嗯/对/好等）且距今 <3s，视为哼声附和不打断并进入让位冷却
  if (lastTextInfo && lastTextInfo.lastText.length > 0 && isBackchannel(lastTextInfo.lastText) && ts - lastTextInfo.lastTextTs < BACKCHANNEL_WINDOW_MS) {
    effects.yieldUntil(sessionId, ts + YIELD_MS);
    effects.resetWindow();
    return false;
  }
  interruptSession(ctx, state);
  // info 触发后进入让位冷却
  effects.yieldUntil(sessionId, ts + YIELD_MS);
  return true;
}

/** 打断当前回合：世代递增 + abort + interrupted 广播 + 回 listening（M3：已播残句截断入历史） */
export function interruptSession(ctx: SessionActionContext, state: DiscussionSessionState): void {
  // info M3：bumpEpoch 前读已播边界与已播句子文本（bump 会清计数与记录）
  const spokenCount = state.ttsQueue.getSpokenCount();
  const spokenSentences = state.ttsQueue.getEnqueuedSentences().slice(0, spokenCount);
  state.ttsEpoch = state.ttsQueue.bumpEpoch();
  state.abortController?.abort();
  ctx.publish({ type: 'interrupted', epoch: state.ttsEpoch }, state.sessionId);
  appendInterruptedAssistant(ctx, state, spokenCount, spokenSentences);
  if (state.phase === 'agent-speaking') {
    state.phase = 'listening';
    ctx.broadcastState(state);
  }
}

/** M3：按已播句数追加打断残句消息（0 句不入历史维持现状；已播句子拼接为历史记录） */
function appendInterruptedAssistant(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  spokenCount: number,
  spokenSentences: string[],
): void {
  // info 未播任何句（LLM 刚开头）：不打断历史，维持现状
  if (spokenCount <= 0) {
    return;
  }
  // info 历史尾部已是本回合 assistant 消息（流式中途已入历史的场景）：只回写截断边界不追加
  const last = state.messages[state.messages.length - 1];
  if (last && last.role === 'assistant') {
    if (!last.spokenUntilSentence) {
      last.spokenUntilSentence = spokenCount;
      ctx.publish({ type: 'message', message: { ...last } }, state.sessionId);
    }
    return;
  }
  // info 已播句子拼接为 assistant 消息入历史并广播（未播残句不入历史，prompts 按 spokenUntilSentence 截断兜底）
  const message: DiscussionMessage = {
    id: `msg-interrupted-${state.ttsEpoch}`,
    role: 'assistant',
    kind: 'text',
    text: spokenSentences.join(''),
    spokenUntilSentence: spokenCount,
    createdAt: Date.now(),
  };
  state.messages.push(message);
  ctx.publish({ type: 'message', message }, state.sessionId);
}

/** 附件回合上下文：在会话动作上下文上追加 LLM 回合函数与墙钟（核心构造时注入） */
export interface SessionAttachmentContext extends SessionActionContext {
  /** LLM 回合（默认 runDiscussionTurn） */
  runTurn: typeof runDiscussionTurn;
  /** 墙钟（毫秒；消息 createdAt 取值） */
  now: () => number;
}

/** 回合段输入（文本或附件，二选一透传 chat） */
type SegmentTurnInput = { text: string } | { attachment: { name: string; content: string } };

/** 运行一段 LLM 回合并收尾：异常兜底不重复广播；打断/结束不覆盖新阶段（附件与语音段共用） */
export async function runSegmentTurn(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  runTurn: typeof runDiscussionTurn,
  input: SegmentTurnInput,
): Promise<void> {
  try {
    await runTurn(new DiscussionTurnHostImpl(state, ctx.publish), input, defaultDiscussionTurnDeps);
  } catch {
    // info chat 内部已广播 llm-error；此处兜底不重复广播
  } finally {
    // info 打断/结束不覆盖新阶段；endSession 已接管则不回写
    if (state.phase === 'agent-speaking') {
      state.phase = 'listening';
      state.abortController = null;
      ctx.broadcastState(state);
    }
  }
}

/** 附件消息 id 序号（attach-<n>，进程内单调递增保证唯一） */
let attachmentSeq = 0;

/** 上行附件：仅 listening 有效 → file 消息入历史并广播 → 置 agent-speaking 触发 LLM 回合（复用 handleSegment 尾段同款回合启动路径） */
export async function handleSessionAttachment(
  ctx: SessionAttachmentContext,
  sessionId: string,
  name: string,
  content: string,
): Promise<void> {
  const state = ctx.sessions.get(sessionId);
  if (!state || state.phase !== 'listening') {
    return;
  }
  // info 入历史 + 广播 message（file 消息 text 为文件名，完整内容随 attachment 携带）
  attachmentSeq += 1;
  const message: DiscussionMessage = {
    id: `attach-${attachmentSeq}`,
    role: 'user',
    kind: 'file',
    text: name,
    attachment: { name, content },
    createdAt: ctx.now(),
  };
  state.messages.push(message);
  ctx.publish({ type: 'message', message }, sessionId);
  // info 置 agent-speaking（回合开始即播报态）并启动回合（复用语音段同款回合运行路径）
  state.phase = 'agent-speaking';
  state.abortController = new AbortController();
  ctx.broadcastState(state);
  await runSegmentTurn(ctx, state, ctx.runTurn, { attachment: { name, content } });
}

/** 可恢复判定：非 closed 且非 converging（brief-ready 可恢复供继续讨论；在途收敛不抢恢复位） */
function isResumable(state: DiscussionSessionState): boolean {
  return state.phase !== 'closed' && state.phase !== 'converging';
}

/** 按 id 取可恢复会话（不存在或不可恢复回 null） */
export function resumeTargetOf(
  sessions: Map<string, DiscussionSessionState>,
  sessionId: string,
): DiscussionSessionState | null {
  const state = sessions.get(sessionId);
  return state && isResumable(state) ? state : null;
}

/** 最近可恢复会话（Map 插入序即会话序，取最后一个可恢复项；无则 null） */
export function latestResumeTarget(sessions: Map<string, DiscussionSessionState>): DiscussionSessionState | null {
  let latest: DiscussionSessionState | null = null;
  for (const state of sessions.values()) {
    if (isResumable(state)) {
      latest = state;
    }
  }
  return latest;
}

/** 恢复会话（I3）：brief-ready 会话回 listening 继续讨论（brief 保留供复用，收敛幂等表在途残留不影响）；其余态幂等直返 */
export function resumeSession(ctx: SessionActionContext, sessionId: string): SessionActionResult {
  const state = ctx.sessions.get(sessionId);
  if (!state) {
    throw new Error(`会话不存在: ${sessionId}`);
  }
  if (state.phase === 'brief-ready') {
    state.phase = 'listening';
    ctx.broadcastState(state);
  }
  return { sessionId, phase: state.phase };
}

/** 会话表容量上限（超过即淘汰最老的可淘汰会话） */
const SESSION_LIMIT = 8;

/** M1：会话表超限淘汰最老的非活跃会话（listening/finalizing/agent-speaking/converging 活跃态不清；brief-ready/其余可淘汰） */
export function pruneSessions(ctx: SessionActionContext): void {
  if (ctx.sessions.size <= SESSION_LIMIT) {
    return;
  }
  for (const [id, state] of ctx.sessions) {
    if (ctx.sessions.size <= SESSION_LIMIT) {
      break;
    }
    // info 活跃态（讨论进行中/收敛中）不淘汰；brief-ready 历史已落检查点文件可安全清内存
    if (state.phase === 'listening' || state.phase === 'finalizing' || state.phase === 'agent-speaking' || state.phase === 'converging') {
      continue;
    }
    state.ttsQueue.dispose();
    ctx.sessions.delete(id);
    ctx.onSessionClosed?.(id);
  }
}
