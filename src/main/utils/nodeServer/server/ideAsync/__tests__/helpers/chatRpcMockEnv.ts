/**
 * chatRpc 重依赖 mock 环境（信封旁路系列测试共用）。
 *
 * 引入顺序约束：必须在 import chatRpc 之前引入本模块，
 * 保证 mock 注册早于被测模块求值（jest 模块表按解析路径生效）。
 */

jest.mock('../../../../../aiRuntime/ide/chat/ideChatService', () => ({
  ATTACHMENT_RELPATH_PREFIX: '.yuna/attachments/',
  getAttachmentDir: jest.fn(() => '/tmp/feature-envelope-bypass-attachments'),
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
  readAutoContinuationSettings: jest.fn(() => ({})),
  resetThreadLoopGuard: jest.fn(),
  deliverIrcToSubAgent: jest.fn(),
  isSubAgentRunning: jest.fn(() => false),
  readIdeSettingsRootSnapshot: jest.fn(() => ({})),
  readAgentSettingsSnapshot: jest.fn(() => ({})),
  resumeSubagentFromInit: jest.fn(),
  runBtwQuestion: jest.fn(async () => ({ ok: true })),
  // info 线程结束清理与子代理任务 API（本 mock 环境按无副作用桩，补齐 chatRpc 全部运行时引用）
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

jest.mock('../../../../../aiRuntime/ide/chat/usageStatsService', () => ({
  readAgentLineByDay: jest.fn(() => ({})),
  recordAgentLineDelta: jest.fn(),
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
  getYunaWindowSurfaceById: jest.fn(() => null),
  focusYunaWindowById: jest.fn(async () => false),
  createAsyncEditorWindow: jest.fn(() => 'created'),
  resolveYunaWindowHostId: jest.fn(() => null),
  broadcastToYunaWindows: jest.fn(),
}));

export {};
