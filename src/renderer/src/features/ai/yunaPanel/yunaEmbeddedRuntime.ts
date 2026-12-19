// info 终端嵌入会话运行时装配：把动态状态与固定空实现合并为 yuna 流式 hook 契约
import type { MutableRefObject } from 'react';
import { message as antdMessage } from 'antd';
import {
  streamingStore,
  useStreamingChatControls,
  useStreamingChatSubscription,
} from '../../../../packages/ide/src/features/yuna/panelEntry';

// info 流式 hook 运行时完整契约
export type YunaEmbeddedRuntime = Parameters<typeof useStreamingChatControls>[0] &
  Parameters<typeof useStreamingChatSubscription>[0];

// info 动态输入（固定空实现在本模块补齐）
export type YunaEmbeddedRuntimeInput = Pick<
  YunaEmbeddedRuntime,
  | 'shell'
  | 'composerMode'
  | 'currentId'
  | 'setCurrentId'
  | 'loadMessages'
  | 'refreshThreads'
  | 'setMessages'
  | 'setMessagesThreadId'
  | 'setStreamingThinking'
  | 'clearStreamingToolPreviewNow'
  | 'resetLiveAgentBlocks'
  | 'beginStream'
  | 'resetStreamingSession'
  | 'clearInFlightIpcRouting'
  | 'ipcInFlightChatThreadIdRef'
  | 'ipcStreamNonceRef'
  | 'offThreadStreamDraftsRef'
  | 'flashComposerAttachErr'
  | 't'
  | 'planBuildPendingMarkerRef'
  | 'setAwaitingReply'
  | 'setStreamingThreadId'
  | 'streamingThreadId'
  | 'streamStartedAtRef'
  | 'markAwaitingAsyncWork'
  | 'markFirstToken'
  | 'setStreaming'
  | 'streamingToolPreviewClearTimerRef'
  | 'streamThreadRef'
  | 'setToolApprovalRequest'
  | 'setLastTurnUsage'
  | 'recordThoughtSeconds'
  | 'currentIdRef'
  | 'workspaceRoot'
  | 'selectedKnowledgeBaseIds'
> & {
  // info 编辑重发锚点 ref（发送前写入，运行时读取；与面板展示状态解耦）
  resendFromUserIndexRef?: MutableRefObject<number | null>;
  // info 编辑重发稳定消息 id ref（与索引同步写入；后端优先按 id 定位）
  resendMessageIdRef?: MutableRefObject<string | null>;
  // info 当前线程模型覆盖（空=回落全局默认）
  currentThreadModelId?: string;
  // info 交互门降级 setter（无 UI 安全终止）
  setCfgApprovalRequest: (value: unknown) => void;
  // info 用户输入门降级 setter
  setRootUserInputRequest: (threadId: string, request: unknown) => void;
  // info 错误上限门降级 setter
  setMistakeLimitRequest: (value: unknown) => void;
  // info 首包预警门降级 setter
  setFirstChunkGateRequest: (value: unknown) => void;
};

// info 空实现：宿主未承载的运行态写入
const NOOP = (): void => undefined;
// info 空状态写入：满足 Dispatch 契约
const NOOP_SET = (): void => undefined;

// info 装配运行时
export function buildYunaEmbeddedRuntime(input: YunaEmbeddedRuntimeInput): YunaEmbeddedRuntime {
  // info 编辑重发锚点（run 时读取 ref，保证发送前写入立即生效）
  const resendRef = input.resendFromUserIndexRef;
  // info 编辑重发稳定消息 id（与索引同步读取）
  const resendMessageIdRef = input.resendMessageIdRef;
  return {
    ...input,
    // info 发送前置守卫的纯提示通道：避免无用户消息时追加出无法重试的孤儿失败气泡
    flashBanner: (text: string) => {
      void antdMessage.error(text);
    },
    // info 外部焦点登记同步：定向推送命中时切换当前线程并刷新消息
    applyExternalFocus: (threadId) => {
      if (!threadId) {
        return;
      }
      input.currentIdRef.current = threadId;
      input.setCurrentId(threadId);
    },
    // info 待决交互兜底：嵌入入口由流事件与宿主初始化承载，无额外快照拉取
    recoverPendingInteractions: NOOP,
    // info 壳与线程
    restoreAgentSession: NOOP,
    defaultModel: '',
    currentThreadModelId: input.currentThreadModelId?.trim() ?? '',
    composerMode: input.composerMode ?? 'agent',
    teamSettings: undefined,
    modelEntries: [],
    // info 编辑重发锚点由 ref 提供，供 useStreamingChatControls 选择 chat:editResend 分支
    get resendFromUserIndex(): number | null {
      return resendRef?.current ?? null;
    },
    // info 锚点写入：支持函数式更新，发送失败时 hook 可回写锚点
    setResendFromUserIndex: (action) => {
      if (!resendRef) {
        return;
      }
      const prev = resendRef.current;
      resendRef.current =
        typeof action === 'function' ? action(prev) : action;
    },
    // info 编辑重发稳定消息 id：与索引同口径 ref，发送失败时 hook 可回写
    get resendMessageId(): string | null {
      return resendMessageIdRef?.current ?? null;
    },
    setResendMessageId: (action) => {
      if (!resendMessageIdRef) {
        return;
      }
      const prev = resendMessageIdRef.current;
      resendMessageIdRef.current =
        typeof action === 'function' ? action(prev) : action;
    },
    // info 内联片段由面板持有，运行时无需额外状态
    setInlineResendSegments: NOOP_SET,
    setComposerSegments: NOOP_SET,
    // info 流式仓库写入
    setStreamingToolPreview: streamingStore.setStreamingToolPreview,
    setLiveAssistantBlocks: streamingStore.setLiveAssistantBlocks,
    // info 计划/团队/审阅能力（终端抽屉不承载）
    clearAgentReviewForThread: NOOP,
    clearRootUserInputRequest: NOOP,
    startTeamSession: NOOP,
    clearPlanQuestion: NOOP,
    clearMistakeLimitRequest: NOOP,
    setPlanQuestion: NOOP_SET,
    setPlanQuestionRequestId: NOOP_SET,
    showTransientToast: NOOP,
    setThreadContextUsage: NOOP_SET,
    setFileChangesDismissed: NOOP_SET,
    setDismissedFiles: NOOP_SET,
    setExecutedPlanKeys: NOOP_SET,
    setAgentReviewPendingByThread: NOOP_SET,
    setParsedPlan: NOOP_SET,
    reconcilePlanFromExecutionTodos: NOOP,
    setPlanFilePath: NOOP_SET,
    setPlanFileRelPath: NOOP_SET,
    applyTeamPayload: NOOP,
    syncTeamSessionIfDrifted: NOOP,
    markThreadUnread: NOOP,
  };
}
