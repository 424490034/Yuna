// info 语音讨论会话动作层：指令分派 / pending 确认 / 收敛 / VAD 打断（自核心拆分，保持核心 ≤250 行）
// info 经 SessionActionContext 注入会话表与广播回调，核心类只保留状态机主流程（handleSegment/VAD 上行/快照）
import type {
  DesignBrief,
  DiscussionDepth,
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
} from '../../../../../../shared/ide/discussionSettings';
import { DiscussionTurnHostImpl, type DiscussionSessionState } from './discussionSessionHost';
import type { runDiscussionTurn } from './chat';
import { defaultDiscussionTurnDeps } from './chatDeps';
import { generateBrief } from './brief';
import { writeCheckpoint } from './checkpoint';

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

/** 打断当前回合：世代递增 + abort + interrupted 广播 + 回 listening */
export function interruptSession(ctx: SessionActionContext, state: DiscussionSessionState): void {
  state.ttsEpoch = state.ttsQueue.bumpEpoch();
  state.abortController?.abort();
  ctx.publish({ type: 'interrupted', epoch: state.ttsEpoch }, state.sessionId);
  if (state.phase === 'agent-speaking') {
    state.phase = 'listening';
    ctx.broadcastState(state);
  }
}

/** 附件回合上下文：在会话动作上下文上追加 LLM 回合函数与墙钟（核心构造时注入） */
export interface SessionAttachmentContext extends SessionActionContext {
  /** LLM 回合（默认 runDiscussionTurn） */
  runTurn: typeof runDiscussionTurn;
  /** 墙钟（毫秒；消息 createdAt 取值） */
  now: () => number;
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
  // info 置 agent-speaking（回合开始即播报态）并启动回合
  state.phase = 'agent-speaking';
  state.abortController = new AbortController();
  ctx.broadcastState(state);
  try {
    await ctx.runTurn(new DiscussionTurnHostImpl(state, ctx.publish), { attachment: { name, content } }, defaultDiscussionTurnDeps);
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
