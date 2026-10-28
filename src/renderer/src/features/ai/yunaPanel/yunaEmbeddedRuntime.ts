// info 终端嵌入会话运行时装配：把动态状态与固定空实现合并为 yuna 流式 hook 契约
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
> & {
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
  return {
    ...input,
    // info 壳与线程
    restoreAgentSession: NOOP,
    defaultModel: '',
    currentThreadModelId: input.currentThreadModelId?.trim() ?? '',
    composerMode: input.composerMode ?? 'agent',
    teamSettings: undefined,
    modelEntries: [],
    // info 输入与队列（终端不支持附加/队列/编辑重发）
    resendFromUserIndex: null,
    setResendFromUserIndex: NOOP_SET,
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
