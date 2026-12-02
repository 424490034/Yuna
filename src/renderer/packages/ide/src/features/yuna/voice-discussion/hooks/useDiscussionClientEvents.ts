/**
 * useDiscussionClient 事件分发：SSE 事件归约 reducer + 订阅通道 hook。
 * reducer 为纯函数；tts-frame / interrupted / error 的播放器与提示副作用在通道 hook 内处理。
 */

import { useCallback, useMemo, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import type {
  DesignBrief,
  DiscussionEvent,
  DiscussionMessage,
  DiscussionPhase,
  DiscussionRail,
  DiscussionSnapshot,
  ModeratorParticipant,
  PendingFrameChange,
} from '../../../../../../../../shared/ide/discussionSettings';
import { createDiscussionSseClient } from '../utils/sseClient';

/** 核心聚合状态（由 SSE 事件 reducer 维护，快照/指令全量覆盖） */
export interface DiscussionCoreState {
  /** 会话快照（SSE snapshot 事件 / start 响应） */
  snapshot: DiscussionSnapshot | null;
  /** 当前阶段便捷值 */
  phase: DiscussionPhase | 'idle';
  /** 已过秒数（state 事件驱动，本地定时器兜底每秒 +1） */
  elapsedSec: number;
  /** 消息流（snapshot.messages + asr-final/message 增量维护） */
  messages: DiscussionMessage[];
  /** 进行中 AI 消息的流式文本（llm-delta 累积，assistant 消息入历史后清空） */
  streamingText: string;
  /** 流式回合 id（换代检测，内部字段不对外暴露） */
  streamTurnId: string | null;
  /** Rail 状态 */
  rail: DiscussionRail | null;
  /** Pending 变更 */
  pending: PendingFrameChange | null;
  /** Brief */
  brief: DesignBrief | null;
  /** 主对话 agent 工具调用中（agent-working 事件置位，done/新阶段回落） */
  agentWorking: boolean;
  /** 进行中工具调用的角色（主持人编排路径携带；单助手路径为 null） */
  agentWorkingSpeaker: DiscussionMessage['speaker'] | null;
  /** 本轮主持人与专家状态（主持人模式；空表示隐藏状态条） */
  moderatorRoster: ModeratorParticipant[] | null;
}

/** 核心聚合状态初始值（idle / 全空） */
export const INITIAL_CORE_STATE: DiscussionCoreState = {
  snapshot: null,
  phase: 'idle',
  elapsedSec: 0,
  messages: [],
  streamingText: '',
  streamTurnId: null,
  rail: null,
  pending: null,
  brief: null,
  agentWorking: false,
  agentWorkingSpeaker: null,
  moderatorRoster: null,
};

/** 由服务端快照构建核心状态（全量替换基准） */
export function buildCoreFromSnapshot(snapshot: DiscussionSnapshot): DiscussionCoreState {
  return {
    snapshot,
    phase: snapshot.phase,
    elapsedSec: snapshot.elapsedSec,
    messages: [...snapshot.messages],
    streamingText: '',
    streamTurnId: null,
    rail: snapshot.rail,
    pending: snapshot.pending,
    brief: snapshot.brief,
    agentWorking: false,
    agentWorkingSpeaker: null,
    moderatorRoster: snapshot.moderatorRoster ?? null,
  };
}

/** 归属判定：事件带归属 sessionId 且与当前会话不一致时丢弃（无归属放行，兼容旧广播路径） */
export function isForeignDiscussionEvent(evt: DiscussionEvent, currentSessionId: string): boolean {
  // info 快照事件以 state.sessionId 为准（首帧帧可能没有顶层 sessionId）；骨架期允许首帧建立基准
  if (evt.type === 'snapshot') {
    const snapshotSessionId = evt.state?.sessionId ?? evt.sessionId ?? '';
    if (!currentSessionId || !snapshotSessionId) {
      return false;
    }
    return snapshotSessionId !== currentSessionId;
  }
  return typeof evt.sessionId === 'string' && evt.sessionId !== currentSessionId;
}

/** 归约单个 SSE 事件到下一个核心状态（未知/不适用事件原样返回） */
export function reduceDiscussionEvent(state: DiscussionCoreState, evt: DiscussionEvent): DiscussionCoreState {
  // info 多窗口归属过滤：带归属且非本窗口会话的事件直接丢弃，防另一会话字幕/状态串流污染本窗口
  if (isForeignDiscussionEvent(evt, state.snapshot?.sessionId ?? '')) {
    return state;
  }
  switch (evt.type) {
    // info 快照全量替换（骨架期首帧 state 可为 null，忽略）
    case 'snapshot':
      return evt.state ? buildCoreFromSnapshot(evt.state) : state;

    case 'state':
      return { ...state, phase: evt.phase, elapsedSec: evt.elapsedSec, agentWorking: false, agentWorkingSpeaker: null };

    // info 主对话 agent 工具调用中（toolBeep 等价物）：置 working 态并记录角色（state/message/llm-delta 事件回落）
    case 'agent-working':
      return { ...state, agentWorking: true, agentWorkingSpeaker: evt.speaker ?? null };

    // info 主持人本轮角色状态（空列表表示隐藏状态条）
    case 'moderator-roster':
      return { ...state, moderatorRoster: evt.participants.length > 0 ? evt.participants : null };

    // info 用户语音段落历史：同 segmentId 去重（重传/重复事件只保留一条）
    case 'asr-final': {
      if (state.messages.some((item) => item.id === evt.segmentId)) {
        return state;
      }
      return {
        ...state,
        messages: [...state.messages, { id: evt.segmentId, role: 'user', kind: 'text', text: evt.text, createdAt: Date.now() }],
        moderatorRoster: null,
      };
    }

    // info 识别失败标记消息：独立 id 前缀避免占用 segmentId 位（后续同段 asr-final 仍可追加）；同 id 去重替换不堆叠
    case 'asr-error': {
      const errId = `err-${evt.segmentId}`;
      const nextMessage: DiscussionMessage = {
        id: errId,
        role: 'user',
        kind: 'text',
        text: `[识别失败] ${evt.message}`,
        createdAt: Date.now(),
      };
      const exists = state.messages.some((item) => item.id === errId);
      const messages = exists
        ? state.messages.map((item) => (item.id === errId ? nextMessage : item))
        : [...state.messages, nextMessage];
      return { ...state, messages };
    }

    // info 流式增量：同 turnId 追加，换代直接重起（正文到达即回落 working 态）
    case 'llm-delta':
      if (state.streamTurnId === evt.turnId) {
        return { ...state, streamingText: state.streamingText + evt.delta, agentWorking: false, agentWorkingSpeaker: null };
      }
      return { ...state, streamingText: evt.delta, streamTurnId: evt.turnId, agentWorking: false, agentWorkingSpeaker: null };

    // info 最终消息：同 id 替换、否则追加；assistant 消息入历史即清流式文本
    case 'message': {
      const exists = state.messages.some((item) => item.id === evt.message.id);
      const messages = exists
        ? state.messages.map((item) => (item.id === evt.message.id ? evt.message : item))
        : [...state.messages, evt.message];
      if (evt.message.role === 'assistant') {
        return { ...state, messages, streamingText: '', streamTurnId: null };
      }
      return { ...state, messages };
    }

    // info 打断：流式文本作废并清空本轮角色状态条（播放器 stopAll/setEpoch 副作用在 hook 层）
    case 'interrupted':
      return { ...state, streamingText: '', streamTurnId: null, moderatorRoster: null };

    case 'rail':
      return { ...state, rail: evt.rail };

    case 'pending-change':
      return { ...state, pending: evt.change };

    case 'brief-ready':
      return { ...state, brief: evt.brief, moderatorRoster: null };

    // info tts-frame / tts-skip / error 不改核心状态（副作用在通道 hook）
    default:
      return state;
  }
}

/** tts-frame 事件形状（播放器转发入参） */
type TtsFrameEvent = Extract<DiscussionEvent, { type: 'tts-frame' }>;

/** 订阅通道 hook 入参 */
export interface UseDiscussionChannelParams {
  /** 核心状态 setter（useState 函数式更新，稳定引用） */
  setCore: Dispatch<SetStateAction<DiscussionCoreState>>;
  /** 当前会话 id 镜像（快照应用时回填） */
  sessionIdRef: MutableRefObject<string>;
  /** 静音本地同步（含采音镜像，主 hook 持有去重守卫） */
  syncMuted: (muted: boolean) => void;
  /** TTS 帧转发 */
  pushFrame: (evt: TtsFrameEvent) => void;
  /** 打断世代更新 */
  setEpoch: (epoch: number) => void;
  /** 立即停止播放 */
  stopAll: () => void;
  /** 错误提示 */
  showError: (message: string) => void;
  /** asr-final 旁路（记录最近用户转写文本，backchannel 让位上行用） */
  onAsrFinal?: (evt: DiscussionEvent) => void;
  /** interrupted 旁路（打断裁决落地：冲出打断模式期间挂起的用户打断语段） */
  onInterrupted?: () => void;
}

/** 订阅通道 hook 返回 */
export interface DiscussionChannelApi {
  /** 连接 SSE（幂等；带 sessionId 时首帧回该会话真实快照） */
  connectSse: (sessionId?: string) => void;
  /** 断开 SSE */
  disconnectSse: () => void;
  /** 应用服务端快照（全量替换核心状态并同步会话 id / 静音） */
  applySnapshot: (snapshot: DiscussionSnapshot) => void;
}

/** SSE 订阅通道 hook：持有客户端实例，完成事件到状态的分发与播放器副作用 */
export function useDiscussionChannel({
  setCore,
  sessionIdRef,
  syncMuted,
  pushFrame,
  setEpoch,
  stopAll,
  showError,
  onAsrFinal,
  onInterrupted,
}: UseDiscussionChannelParams): DiscussionChannelApi {
  /** SSE 客户端（生命周期内复用，connect 幂等） */
  const sseRef = useRef<ReturnType<typeof createDiscussionSseClient> | null>(null);

  /** 应用服务端快照（全量替换核心状态并同步会话 id / 静音） */
  const applySnapshot = useCallback(
    (snapshot: DiscussionSnapshot): void => {
      sessionIdRef.current = snapshot.sessionId;
      setCore(buildCoreFromSnapshot(snapshot));
      syncMuted(snapshot.muted);
    },
    [setCore, sessionIdRef, syncMuted],
  );

  /** SSE 事件分发：归属过滤 + 播放器副作用 + 错误提示 + 核心 reducer + asr-final 旁路 */
  const handleSseEvent = useCallback(
    (evt: DiscussionEvent): void => {
      // info 多窗口归属过滤：外会话事件不进 reducer 也不触发播放器/提示副作用
      if (isForeignDiscussionEvent(evt, sessionIdRef.current)) {
        return;
      }
      if (evt.type === 'tts-frame') {
        pushFrame(evt);
      } else if (evt.type === 'interrupted') {
        setEpoch(evt.epoch);
        stopAll();
        // info 打断语续采：打断裁决落地，冲出打断模式期间挂起的用户语音段（先于离模丢弃逻辑）
        onInterrupted?.();
      } else if (evt.type === 'error') {
        showError(evt.message);
      } else if (evt.type === 'moderator-fallback') {
        // info 主持人编排降级提示：走错误提示旁路（核心状态不改，本轮回退线程桥直答）
        showError(evt.message);
      } else if (evt.type === 'asr-final') {
        onAsrFinal?.(evt);
      }
      setCore((prev) => reduceDiscussionEvent(prev, evt));
    },
    [pushFrame, setEpoch, stopAll, showError, setCore, sessionIdRef, onAsrFinal, onInterrupted],
  );

  /** 首次渲染创建 SSE 客户端（事件回调捕获稳定引用） */
  if (!sseRef.current) {
    sseRef.current = createDiscussionSseClient({ onEvent: handleSseEvent });
  }

  /** 连接 SSE（幂等；带 sessionId 时首帧回该会话真实快照） */
  const connectSse = useCallback((sessionId?: string): void => {
    sseRef.current?.connect(sessionId);
  }, []);

  /** 断开 SSE */
  const disconnectSse = useCallback((): void => {
    sseRef.current?.disconnect();
  }, []);

  // info 稳定通道对象：三个回调均为 useCallback 稳定引用，包裹后身份跨渲染不变，
  // 避免清理 effect 依赖 channel 每渲染重跑导致 disconnectSse 误断开 SSE
  return useMemo(() => ({ connectSse, disconnectSse, applySnapshot }), [connectSse, disconnectSse, applySnapshot]);
}
