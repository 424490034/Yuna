/**
 * chatRpc 重依赖 mock 环境（统计清理集成测试用）。
 *
 * 与 chatRpcMockEnv 的差异：不 mock usageStatsService，
 * 让会话删除走真实事件清理与 rollup 重建链路。
 */

// info 窗口登记种类替身表（chatRpc 建会时按调用方窗口种类登记线程来源表面）
const mockWindowKindById = new Map<string, string>();

jest.mock('../../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/feature-envelope-bypass-attachments'),
  setThreadSurfaceOrigin: jest.fn(),
  abortIdeChat: jest.fn(),
  compactHistoryForModelSend: jest.fn(),
  createIdeChatMessageId: jest.fn(() => 'msg-test'),
  getIdeRunningTurnSummaries: jest.fn(() => []),
  isIdeChatRunning: jest.fn(() => false),
  pushIdeChatEvent: jest.fn(),
  readIdeMemoryExtractionThresholds: jest.fn(() => ({
    beforeFirst: 10,
    between: 10,
    toolCallsBetween: 10,
  })),
  readIdeUsageEvents: jest.fn(() => []),
  readIdeUsageStatsSetting: jest.fn(() => true),
  registerSubAgentLiveTextSink: jest.fn(),
  registerSubAgentProgressSink: jest.fn(),
  registerIdeThreadModelOverrideReader: jest.fn(),
  registerTaskStepsProgressStore: jest.fn(),
  cancelBtwQuestion: jest.fn(),
  clearBtwHistory: jest.fn(),
  readBtwBackfill: jest.fn(() => ''),
  removeSubAgentTasksForThread: jest.fn(),
  resolveIdeThreadModelRuntime: jest.fn(() => null),
  runIdeChatTurn: jest.fn(),
  listSubAgentSnapshotViews: jest.fn(() => []),
  snapshotSubAgentRegistry: jest.fn(() => []),
  restoreSubAgentRegistry: jest.fn(),
  generateIdeThreadTitle: jest.fn(),
  hasRunningIdeTurn: jest.fn(() => false),
  resumeIdeTurnFromGate: jest.fn(),
  setAbortReconcileSink: jest.fn(),
  setPendingGateSink: jest.fn(),
  resolveIdeAuxiliaryModelConfig: jest.fn(() => null),
  resolveIdeModelRuntimeConfig: jest.fn(() => null),
  readIdeRetryFallbackSettings: jest.fn(() => ({ globalChain: [], fallbackOn: 'any' })),
  readAutoContinuationSettings: jest.fn(() => ({})),
  resetThreadLoopGuard: jest.fn(),
  deliverIrcToSubAgent: jest.fn(),
  isSubAgentRunning: jest.fn(() => false),
  readIdeSettingsRootSnapshot: jest.fn(() => ({})),
  readAgentSettingsSnapshot: jest.fn(() => ({})),
  resolveSideCommandForSend: jest.fn(async () => null),
  resumeSubagentFromInit: jest.fn(),
  runBtwQuestion: jest.fn(async () => ({ ok: true })),
  onIdeThreadEnded: jest.fn(),
  closeSubAgentTask: jest.fn(() => null),
  getSubAgentTaskStatus: jest.fn(() => null),
  isSubAgentTaskActive: jest.fn(() => false),
  sendSubAgentTaskInput: jest.fn(async () => undefined),
}));

jest.mock('../../../../../aiRuntime/ide/team/ideTeamOrchestrator', () => ({
  getIdeTeamSessionSnapshot: jest.fn(() => null),
  startTeamTurn: jest.fn(),
  respondTeamPlanApproval: jest.fn(),
  abortTeamSessionIfRunning: jest.fn(),
  isTeamSessionRunning: jest.fn(() => false),
  removeIdeTeamSessionRecord: jest.fn(),
}));

jest.mock('../../../../../aiRuntime/ide/chat/agentSnapshotService', () => ({
  acceptFileHunkInWorkspace: jest.fn(),
  applyChunkToWorkspace: jest.fn(),
  revertFileHunkInWorkspace: jest.fn(),
  clearThreadSnapshots: jest.fn(),
  getSnapshotPreviousContent: jest.fn(() => null),
  keepSnapshots: jest.fn(),
  listSnapshotPaths: jest.fn(() => []),
  revertAllToSnapshot: jest.fn(),
  revertFileToSnapshot: jest.fn(),
  seedSnapshot: jest.fn(),
}));

jest.mock('../../../../../aiRuntime/ide/memory/memdir', () => ({
  buildMemoryEntrypoint: jest.fn(),
  MEMORY_DIR: '.yuna/memory',
  MEMORY_ENTRYPOINT_NAME: 'AGENTS.md',
  scanMemoryTopicFiles: jest.fn(() => []),
}));

jest.mock('../../../../../aiRuntime/ide/chat/gitContextBlock', () => ({
  clearGitContextCacheForRoot: jest.fn(),
}));

jest.mock('../../../../../aiRuntime/ide/chat/extractSkillsCore', () => ({
  migrateLegacyAutoSkillDirs: jest.fn(),
}));

jest.mock('../../../../../aiRuntime/ide/chat/diskSkillsCompatCore', () => ({
  listDiskSkillsCompat: jest.fn(() => []),
}));

jest.mock('../../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: jest.fn(() => null),
  getYunaWindowKindById: jest.fn((id: string) => mockWindowKindById.get(id) ?? null),
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));

/** 清空窗口种类登记（测试用） */
export function clearMockWindowKinds(): void {
  mockWindowKindById.clear();
}

export {};
