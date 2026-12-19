// info 语音讨论会话动作层：指令分派 / pending 确认 / 收敛 / VAD 打断（自核心拆分，保持核心 ≤250 行）
// info 经 SessionActionContext 注入会话表与广播回调，核心类只保留状态机主流程（handleSegment/VAD 上行/快照）
// info 线程桥模式：消息历史/工具执行由主对话线程承载，回合经 bridge.sendTurn 发入主对话 agent（全量工具可用）
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
} from '../../../../../../shared/ide/discussionSettings';
import { isBackchannel } from '../../../../../../shared/ide/discussionBackchannel';
import type { DiscussionSessionState } from './discussionSessionHost';
import { buildDiscussionContextPrefix } from './discussionThreadBridge';
import { SentenceSegmenter } from './sentenceSplitter';
import { runModeratedTurn } from './moderatorOrchestrator';
import { generateBrief } from './brief';
import { removeCheckpoint, writeCheckpoint } from './checkpoint';
import { YIELD_MS } from './discussionSessionVad';
import { rm } from 'node:fs/promises';
import * as path from 'node:path';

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

/** 按会话操作（end/finish/cancel/depth/setMuted/setModerator/setInterrupt 指令分派；未知会话抛错） */
export function handleSessionAction(
  ctx: SessionActionContext,
  action: 'end' | 'finish' | 'cancel' | 'depth' | 'setMuted' | 'setModerator' | 'setInterrupt',
  payload: { sessionId?: string; depth?: DiscussionDepth; muted?: boolean; moderatorOn?: boolean; interruptOn?: boolean },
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
  if (action === 'cancel') {
    cancelSession(ctx, sessionId);
    return { sessionId, phase: 'closed' };
  }
  if (action === 'finish') {
    // info 结束但不生成卡片：与取消同路清场（中止回合/释放 TTS/清 VAD/移出表），不收敛不落盘不产卡
    cancelSession(ctx, sessionId);
    return { sessionId, phase: 'closed' };
  }
  if (action === 'depth') {
    if (!payload.depth) {
      throw new Error('depth 指令缺少 depth 参数');
    }
    state.depth = payload.depth;
    return { sessionId, phase: state.phase };
  }
  if (action === 'setModerator') {
    // info 主持人模式开关：只改状态不广播 message 事件；快照轮询/下一次广播自然携带（下一轮起生效，不影响在途回合）
    if (typeof payload.moderatorOn !== 'boolean') {
      throw new Error('setModerator 指令缺少 moderatorOn 参数');
    }
    state.moderatorOn = payload.moderatorOn;
    return { sessionId, phase: state.phase };
  }
  if (action === 'setInterrupt') {
    if (typeof payload.interruptOn !== 'boolean') {
      throw new Error('setInterrupt 指令缺少 interruptOn 参数');
    }
    state.interruptOn = payload.interruptOn;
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

/** 取消会话（X 右上角关闭 = 取消讨论）：中止在途回合与播放、清 VAD 表项、标记 closed 并移出会话表；不收敛不落盘不产卡 */
export function cancelSession(ctx: SessionActionContext, sessionId: string): void {
  const state = ctx.sessions.get(sessionId);
  if (!state) {
    return;
  }
  // info 中止在途回合（线程 chat:abort + TTS 清队；此后不再接收 VAD/段）
  state.abortController?.abort();
  void state.bridge?.abort().catch(() => undefined);
  state.ttsQueue.dispose();
  state.phase = 'closed';
  // info 会话终止即清理该会话的 VAD 滑窗与让位冷却表项
  ctx.onSessionClosed?.(sessionId);
  ctx.broadcastState(state);
  // info 移出会话表：取消不可恢复、不占容量；广播先于删除保证 closed 态可达渲染层
  ctx.sessions.delete(sessionId);
}

/**
 * 彻底移除讨论（移除卡片）：中止在途回合、删除检查点目录并移出会话表，不可恢复。
 * 先删文件再移出会话表：删除失败时会话保持 closed，渲染层保留卡片供用户重试。
 */
export async function removeDiscussion(ctx: SessionActionContext, sessionId: string): Promise<void> {
  const state = ctx.sessions.get(sessionId);
  if (state) {
    state.abortController?.abort();
    await state.bridge?.abort().catch(() => undefined);
    state.ttsQueue.dispose();
    state.phase = 'closed';
    ctx.onSessionClosed?.(sessionId);
  }
  await removeCheckpoint(sessionId);
  if (state) {
    ctx.sessions.delete(sessionId);
  }
}

/** 收敛主流程：置 converging → abort 在途回合 → 收敛生成（Brief prompt 独立 LLM 调用，不入线程）→ 检查点落盘 → brief-ready */
async function runConverging(
  ctx: SessionActionContext,
  sessionId: string,
  state: DiscussionSessionState,
): Promise<DesignBrief> {
  state.phase = 'converging';
  // info 本轮结束清空角色状态条
  state.moderatorRoster = [];
  ctx.publish({ type: 'moderator-roster', participants: [] }, sessionId);
  // info abort 在途回合（线程 chat:abort + TTS 清空；converging 不再接收 VAD/段）
  state.abortController?.abort();
  if (state.bridge) {
    await state.bridge.abort().catch(() => undefined);
  }
  state.ttsQueue.dispose();
  ctx.broadcastState(state);
  const elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
  // info 收敛走独立 LLM 调用（generateBrief 内置 30s 超时 + 静态回退；不入线程——元操作不产生用户可见消息）
  const brief = await generateBrief({
    sessionId,
    depth: state.depth,
    elapsedSec,
    messages: [...state.messages],
    rail: state.rail,
    changeCount: state.pending?.status === 'accepted' ? 1 : 0,
  });
  // info 收敛中途被 cancel（会话已移出表）：直接放弃，不落盘不产卡
  if (ctx.sessions.get(sessionId) !== state) {
    return brief;
  }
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
    // info 落盘后二次守卫：写入期间被 cancel（会话已移出表）→ 撤销检查点文件并放弃产卡
    if (ctx.sessions.get(sessionId) !== state) {
      await rm(path.dirname(checkpoint.briefPath), { recursive: true, force: true }).catch(() => undefined);
      return brief;
    }
    // info 检查点落盘成功：Rail 标记为已落盘，渲染层展示 ✓ 而非默认告警
    state.rail = { ...state.rail, persisted: true };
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
  // info 用户打断后清空本轮角色状态条
  state.moderatorRoster = [];
  ctx.publish({ type: 'moderator-roster', participants: [] }, state.sessionId);
  // info M3：bumpEpoch 前先取已播边界已播句子文本（bump 后队列清空无法回查）
  const spokenCount = state.ttsQueue.getSpokenCount();
  const spokenSentences = state.ttsQueue.getEnqueuedSentences().slice(0, spokenCount);
  state.ttsEpoch = state.ttsQueue.bumpEpoch();
  state.abortController?.abort();
  // info 线程桥模式：联动取消主对话线程在途回合（chat:abort；静默失败——回合可能已自然结束）
  void state.bridge?.abort().catch(() => undefined);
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

/** 附件回合上下文：在会话动作上下文上追加墙钟（核心构造时注入；线程桥模式下 LLM 回合函数退场） */
export interface SessionAttachmentContext extends SessionActionContext {
  /** 墙钟（毫秒；消息 createdAt 取值） */
  now: () => number;
}

/** 回合段输入（文本或附件；线程桥下附件内容拼入消息文本） */
type SegmentTurnInput = { text: string } | { attachment: { name: string; content: string } };

/**
 * 运行一段主对话 agent 回合并收尾（线程桥模式）：
 * 桥缺省（旧测试路径）时静默返回；语境前缀首轮注入；delta 喂切句器→TTS；done 后 assistant 消息入字幕流。
 * 打断/结束不覆盖新阶段（附件与语音段共用）。
 */
export async function runSegmentTurn(
  ctx: SessionActionContext,
  state: DiscussionSessionState,
  input: SegmentTurnInput,
): Promise<void> {
  const bridge = state.bridge;
  if (!bridge) {
    return;
  }
  // info 回合所有权序号：本回合启动时快照，收尾仅当序号未变（无新回合接棒）才回写状态，防旧收尾覆盖新回合
  const ownTurnSeq = state.turnSeq;
  // info 组装本轮文本：附件内容内联（主对话线程历史是纯文本消息流）
  const turnText =
    'attachment' in input
      ? `[附件] ${input.attachment.name}\n${input.attachment.content}`
      : input.text;
  // info 主持人模式路由：编排接管回合（①分析→②主持人插话→③专家顺序发言→④Rail）；分析失败降级走下方线程桥直答
  if (state.moderatorOn) {
    const handled = await runModeratedTurn(ctx, state, { text: turnText, abortSignal: state.abortController?.signal });
    if (handled) {
      // info 编排收尾：打断/收敛/结束不覆盖新阶段；所有权守卫——期间已有新回合接棒（turnSeq 变）则本收尾弃权
      if (state.phase === 'agent-speaking' && state.turnSeq === ownTurnSeq) {
        state.phase = 'listening';
        state.abortController = null;
        ctx.broadcastState(state);
      }
      return;
    }
    // info 降级：主持人分析失败 → 单助手直答（下方线程桥路径）
  }
  // info 首轮注入口语化语境前缀（随线程历史进入模型上下文，不污染全局设置）
  const isFirstTurn = !state.messages.some((m) => m.role === 'assistant');
  const text = isFirstTurn ? `${buildDiscussionContextPrefix(state.depth)}\n\n${turnText}` : turnText;
  const segmenter = new SentenceSegmenter();
  const ttsEpoch = state.ttsEpoch;
  /** 聚合正文（done 后作为 assistant 消息入字幕流） */
  let fullReply = '';
  try {
    const finalText = await bridge.sendTurn(text, {
      onDelta: (_turnId, delta) => {
        fullReply += delta;
        // info 增量广播 + 切句入 TTS（与旧 chat 流水线同构；epoch 双校验在队列侧）
        ctx.publish({ type: 'llm-delta', turnId: 'turn', delta }, state.sessionId);
        for (const sentence of segmenter.push(delta)) {
          state.ttsQueue.enqueue(sentence, ttsEpoch);
        }
        // info 打断即止读：世代已递增说明用户开口打断，停止喂句（在途合成由 epoch 清队）
        if (state.ttsEpoch !== ttsEpoch) {
          return;
        }
      },
      onToolUse: (toolName) => {
        // info toolBeep 等价物：工具调用状态反馈（渲染层状态条显示「正在查询…」）
        ctx.publish({ type: 'agent-working', toolName }, state.sessionId);
      },
      onDone: (agentText) => {
        // info 以主线程 done 事件的聚合正文为准（含 ttsr 改写后的落库文本）
        fullReply = agentText.length > 0 ? agentText : fullReply;
      },
      onError: (message) => {
        ctx.publish({ type: 'error', code: 'llm-error', message }, state.sessionId);
      },
    });
    fullReply = finalText.length > 0 ? finalText : fullReply;
    // info 冲出切句器残余
    for (const sentence of segmenter.flush()) {
      state.ttsQueue.enqueue(sentence, ttsEpoch);
    }
    // info assistant 消息入字幕流镜像并广播（历史真相源在线程，此处仅字幕流镜像）
    if (fullReply.trim().length > 0 && state.ttsEpoch === ttsEpoch) {
      const assistantMsg: DiscussionMessage = {
        id: `msg-agent-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: 'assistant',
        kind: 'text',
        text: fullReply,
        createdAt: Date.now(),
      };
      state.messages.push(assistantMsg);
      ctx.publish({ type: 'message', message: assistantMsg }, state.sessionId);
    }
  } catch {
    // info sendTurn 异常（chat:send 派发失败）：错误已由 onError 广播，此处兜底不重复
  } finally {
    // info 打断/结束不覆盖新阶段；endSession 已接管则不回写；所有权守卫——期间已有新回合接棒则本收尾弃权
    if (state.phase === 'agent-speaking' && state.turnSeq === ownTurnSeq) {
      state.phase = 'listening';
      state.abortController = null;
      ctx.broadcastState(state);
    }
  }
}

/** 附件消息 id 序号（attach-<n>，进程内单调递增保证唯一） */
let attachmentSeq = 0;

/** 上行附件：仅 listening 有效 → file 消息入历史并广播 → 置 agent-speaking 触发 LLM 回合（复用 handleSegment 尾段相同回合启动路径） */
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
  // info 置 agent-speaking（回合开始即播报态）并启动回合（复用语音段相同回合运行路径）
  state.phase = 'agent-speaking';
  // info 发言段边界：残句计数按本回合清零（打断截断归属不跨回合累计）
  state.ttsQueue.beginSpeech();
  // info 回合所有权递增：旧回合收尾凭序号比对弃权
  state.turnSeq += 1;
  state.abortController = new AbortController();
  ctx.broadcastState(state);
  await runSegmentTurn(ctx, state, { attachment: { name, content } });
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
