import Store from 'electron-store';
import { app, clipboard } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
// info 目录项类型（TTL 清理遍历用）
import type { Dirent } from 'node:fs';
import {
  existsSync,
  statSync,
  mkdirSync,
  appendFileSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { StoreStorageKey } from '../../../../consts';
import type { DesignBrief } from '../../../../../shared/ide/discussionSettings';
import { normalizeDshSessionTitle } from '../../../../../shared/ide/dshSessionTitle';
import type { DshSessionEvent } from '../../../../../shared/ide/dshSessionEventTypes';
import {
  parseDshAssistantLiveChunkEvent,
  parseDshSessionEventPageRequest,
} from '../../../../../shared/ide/dshSessionEventProtocol';
import { createDshSessionEventPage } from '../../../../../shared/ide/dshSessionEventWindow';
import {
  registerDshWorkspaceSessionProvider,
  type DshWorkspaceActivity,
} from './dshWorkspaceRegistry';
import {
  deleteDshSessionSnapshotThread,
  normalizeDshSessionSnapshotFields,
  readDshSessionLog,
  appendDshSessionSnapshotEvent,
  type DshSessionEventIssue,
} from './dshSessionSnapshot';
import { LOG_PATH } from '../../../../config/folderAssets';
import type { LogicFuncProps } from '../../router';
import {
  createTurnLatencyCollector,
  readLastTurnLatency,
  readRecentTurnLatency,
  type TurnLatencyCollector,
} from '../../../aiRuntime/ide/chat/chatLatencyTraceCore';
// info 特性信封提取（chat:send / editResend / queue 载荷 → 轮次特性归属与上下文）
import {
  composeTeamPlanningText,
  extractFeatureTurnInput,
  readFeatureEnvelopeFields,
  toFeatureEnvelopeFields,
  type FeatureEnvelopeQueueItem,
  type FeatureTurnInput,
} from './featureRouting';
import { getHeadlessTurnPolicy } from './headlessTurnPolicy';
// info cordis 插件命令面：插件注册的 /slash 命令在发送入口分发（handler 型直调回显）
// info 官方 CommandRuntime 优先（scope 分层遮蔽），官方未解析回落自建适配器
import {
  executeCordisCommandBridge,
  executeCordisCommandLineBridge,
  findCordisCommandBridge,
} from '../../../aiRuntime/ide/plugins/cordis/services/cordisCommandsBridge';
// info cordis 会话生命周期事件：线程删除时向插件广播 session/disposed（官方 `[session]` 载荷）
import {
  emitCordisAgentInboxInserted,
  emitCordisSessionDisposed,
  emitCordisSessionEvent,
} from '../../../aiRuntime/ide/plugins/cordis/cordisEventBus';
import {
  appendDshHostSessionEvent,
  configureDshSessionEventHost,
} from '../../../aiRuntime/ide/plugins/cordis/services/dshSessionEventAuthority';
import { actDshActionCardThroughOfficialService } from '../../../aiRuntime/ide/plugins/cordis/services/dshActionCardBridge';
import { getRootCtx } from '../../../aiRuntime/ide/plugins/cordis/cordisRuntime';
import { getDshAgentFacade } from '../../../aiRuntime/ide/plugins/cordis/services/dshSessionCompat';
// info 无头渠道历史窗口裁剪（纯函数，仅影响本轮送入模型的历史轮次）
import { trimHistoryByRounds } from './headlessHistoryWindow';
// info 首条消息落库即播种会话标题（纯判定逻辑，便于单测）
import { seedThreadTitle } from './threadTitleSeed';
// info 标题漂移判官：间隔到达后先判标题是否仍贴合最近对话，仅在漂移时重生成
import {
  buildTitleDriftTurns,
  renderTitleDriftContext,
  shouldCheckTitleDrift,
  type TitleDriftSourceMessage,
} from '../../../aiRuntime/ide/chat/titleDriftCore';
import { judgeTitleDrift } from '../../../aiRuntime/ide/chat/titleDriftJudge';
import { installToolApprovalRecordHost } from '../../../aiRuntime/ide/session/toolApprovalRecordHost';
import { restoreInboundMessages } from '../../../aiRuntime/core/secrets/messageTransformCore';
import { createRuntimeSecretRestorer } from '../../../aiRuntime/ide/chat/secretsRuntimeRestoreCore';
import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';
// info 终端域 claude/opencode 分流到 yuna ACP（resident/非终端保持 ide 轮次）
import {
  closeTerminalAcpSession,
  isTerminalAcpTurnActive,
  resolveTerminalChatRoute,
  startTerminalAcpChat,
  stopTerminalAcpChat,
} from './terminalAcpRouting';
import {
  abortIdeChat,
  compactHistoryForModelSend,
  createIdeChatMessageId,
  getIdeRunningTurnSummaries,
  isIdeChatRunning,
  onIdeThreadEnded,
  pushIdeChatEvent,
  readIdeMemoryExtractionThresholds,
  readIdeUsageEvents,
  readIdeUsageStatsSetting,
  registerSubAgentLiveTextSink,
  registerSubAgentProgressSink,
  registerTaskStepsProgressStore,
  removeSubAgentTasksForThread,
  resolveIdeThreadModelRuntime,
  runIdeChatTurn,
  setIdeThreadWindowResolver,
  listSubAgentSnapshotViews,
  snapshotSubAgentRegistry,
  restoreSubAgentRegistry,
  resolveIdeAuxiliaryModelConfig,
  resolveIdeModelRuntimeConfig,
  registerIdeThreadModelOverrideReader,
  readAutoContinuationSettings,
  readIdeRetryFallbackSettings,
  resetThreadLoopGuard,
  type IdeChatAsyncJobMeta,
  type IdeChatAsyncNotifyMeta,
  type IdePlanExecutePayload,
  deliverIrcToSubAgent,
  isSubAgentRunning,
  readIdeSettingsRootSnapshot,
  readAgentSettingsSnapshot,
  cancelBtwQuestion,
  clearBtwHistory,
  readBtwBackfill,
  resolveSideCommandForSend,
  resumeSubagentFromInit,
  runBtwQuestion,
  setThreadSurfaceOrigin,
  costGateStore,
  resolveCostGateBudgets,
  resolveCostGatePricing,
  listSubAgentTaskJobViews,
} from '../../../aiRuntime/ide/chat/ideChatService';
// info 判官成本门：续跑判定逐次尝试前复用会话成本闸，超预算跳过并回退（fail-open）
import { createThreadJudgeCostGate } from '../../../aiRuntime/ide/chat/judgeCostGate';
// info 线程删除联动清理该线程调试会话（含 pending 断点）
import { disposeDapSession } from '../../../aiRuntime/ide/dap/dapToolSession';
import {
  applyCompactionReusePatch,
  normalizeCompactionReuseStateMap,
  type CompactionReusePatch,
  type CompactionReuseRuntime,
  type ThreadCompactionReuseState,
} from '../../../aiRuntime/ide/chat/nativeCompaction/compactionReusePersistCore';
import {
  appendPlanApprovalRecord,
  isPlanApprovedForExecution,
  normalizePlanApprovalRecords,
  resolveApprovedPlanReference,
  type PlanApprovalRecord,
} from '../../../aiRuntime/ide/chat/planApprovalCore';
import {
  clearApprovedPlanReference,
  setApprovedPlanReference,
} from '../../../aiRuntime/ide/chat/planReferenceBridge';
// info 子代理冷恢复：启动扫描 init sidecar + 墓碑，按策略续跑未完成轮次
import { planSubagentRestore } from '../../../aiRuntime/ide/chat/subagentInitCore';
import {
  defaultSubagentTranscriptRoot,
  listSubagentInits,
  listSubagentTombstoneKeys,
  updateSubagentInit,
} from '../../../aiRuntime/ide/chat/subagentInitStore';
// info /compact 命令判定 + 压缩后持久化重写纯核（与轮内 onCompactedHistory 共用）
import {
  buildCompactionSummaryMessage,
  countCompactableConversationMessages,
  describeCompactionFallbackReason,
  hasCompactableRealMessages,
  hasNoMessagesSinceCompaction,
  isCompactCommandMessage,
  isRetainedFromValid,
  resolveCompactionNoOpMessage,
  rewriteCompactedHistory,
  stripKeptTailUsageAnchors,
  withCompactionTaskAnchors,
  type CompactionNoOpReason,
  type CompactionNoticeMeta,
} from '../../../aiRuntime/ide/chat/compactCommandCore';
// info 显示用短摘要：从压缩正文派生折叠态预览，只挂展示元数据
import { buildCompactionDisplaySummary } from '../../../aiRuntime/ide/chat/compactionDisplaySummaryCore';
// info 压缩分相：全量历史重写归入 session.rewrite 相位（阻塞可归因）
import { SESSION_REWRITE_PHASE, withLoopPhase } from '../../../aiRuntime/ide/chat/compactionPhaseCore';
// info 压缩节省账目：与轮内压缩共用同一口径（持久层不重算释放量）
import { buildCompactionSavingsLedger } from '../../../aiRuntime/ide/chat/chatContextCore';
// info /compact 模式与 focus 参数解析（soft / remote / snapcompact + focus）
import {
  appendCompactModeReport,
  findCompactMode,
  parseCompactArgs,
  type CompactMode,
  type ParsedCompactArgs,
} from '../../../aiRuntime/ide/chat/compactModesCore';
// info 内置斜杠命令注册表解析（compact / context / export）
import { resolveBuiltinSlashCommand } from '../../../aiRuntime/ide/chat/builtinSlashCommands';
import { resolveTurnRoute, type TeamUpgradeThresholds } from '../../../aiRuntime/ide/chat/turnRouteCore';
import { loadAdvisorRoster } from '../../../aiRuntime/ide/advisors/advisorRosterLoader';
import { collectPrDiff, collectWorkspaceDiff } from '../../../aiRuntime/ide/review/reviewDiffCollectService';
import { getRecommendedReviewAgentCount, parseUnifiedDiff } from '../../../aiRuntime/ide/review/reviewDiffCore';
import { buildReviewOrchestrationPrompt } from '../../../aiRuntime/ide/chat/reviewOrchestrationCore';
import {
  preparePrCheckout,
  resolveExternalCheckout,
  type PreparedReviewCheckout,
} from '../../../aiRuntime/ide/review/reviewCheckoutService';
import { parseReviewTargetArgs } from '../../../aiRuntime/ide/review/reviewTargetCore';
import { handleAsyncJobRpc } from './asyncJobRpc';
// info /guided-goal 访谈 SOP 提示词（命令展开为模型专用文本）
import { GUIDED_GOAL_INTERVIEW_PROMPT } from '../../../aiRuntime/ide/goals/guidedGoalInterviewCore';
// info /loop 循环命令桥（命令拦截 + 轮末驱动）
import { adoptLoopBody, handleLoopCommand, settleLoopTurn } from '../../../aiRuntime/ide/chat/loopChatBridge';
// info cleanse 修复循环服务（触发入口 + 进度事件挂接）
import {
  startCleanseRun,
  getCleanseRunSnapshot,
  getActiveCleanseRunId,
  type CleanseServiceDeps,
} from '../../../aiRuntime/ide/cleanse/cleanseService';
import { controlCleanseRun, type CleanseControlAction } from '../../../aiRuntime/ide/cleanse/cleanseRunControl';
// info 会话回退（rewind）：核心计划 + 宿主桥接注册
import { buildRewindSummary, planResumeFromSummary, planRewind } from '../../../aiRuntime/ide/chat/rewindCore';
// info 检查点回退：锚点反查 + 活动检查点清理
import { findCheckpointAnchorMessageId } from '../../../aiRuntime/ide/chat/checkpointAnchorCore';
import { clearCheckpoint } from '../../../aiRuntime/ide/chat/checkpointStateStore';
// info 交互门通知点击回调注册（聚焦后定位会话，解耦通知核心与 chatRpc 循环依赖）
import { registerIdeChatNotifyClickHandler } from '../../../aiRuntime/ide/chat/ideChatNotifyCore';
import {
  registerInTurnRewindExecutor,
  registerRewindHandler,
  type RewindResult,
} from '../../../aiRuntime/ide/chat/rewindHost';
// info 会话笔记与新上下文段宿主接入（工具层经桥接回调落库）
import {
  buildContextSegmentArchive,
  registerContextNotesHost,
} from '../../../aiRuntime/ide/chat/contextNotesHost';
import {
  MAX_CONTEXT_NOTES_BYTES,
  readContextNotes,
} from '../../../aiRuntime/ide/session/contextNotesCore';
// info 中断轮恢复：启动时读取轮检查点并补写 failed 消息
import {
  buildInterruptedTurnRestoreEmissions,
  buildInterruptedTurnRestorePlan,
  buildUnfinishedTailMessage,
} from '../../../aiRuntime/ide/chat/restoreInterruptedTurnCore';
// info 续跑子代理收集：从持久化快照装配恢复期「已中断、禁止重派」映射
import {
  collectContinuingSubagents,
  type SubAgentTask,
} from '../../../aiRuntime/ide/chat/subAgentCore';
// info 失败尾裁剪：重试/失败收尾前剔除尾部失败助手与合成结果，防脏上下文重放
import {
  buildRetryPlan,
  type RetryTurnEntry,
} from '../../../aiRuntime/ide/chat/retryRecoveryCore';
import {
  clearTurnCheckpoint,
  readTurnCheckpoints,
} from '../../../aiRuntime/ide/chat/turnCheckpointStore';
// info 上下文来源报告（/context 命令：按消息拆分 token 占用并输出占比）
import {
  buildContextReport,
  buildContextReportText,
  buildMessageUsages,
  formatContextPromptSourceReport,
  formatContextSourceReport,
  formatTurnContextMetrics,
} from '../../../aiRuntime/ide/chat/contextReportCore';
// info 上下文归因快照（六类来源 + 窗口/缓冲/剩余，与计量条同口径）
import {
  buildThreadContextBreakdown,
  buildThreadContextSourceReport,
  markThreadContextSteerPending,
} from '../../../aiRuntime/ide/chat/contextAttributionStore';
// info 会话导出命令（/export [md|json]）：解析、文件名与消息装配
import {
  buildExportFileName,
  parseExportCommand,
  toExportMessages,
  type ParsedExportCommand,
} from '../../../aiRuntime/ide/chat/exportCommandCore';
// info 会话导出正文装配（Markdown / JSON）
import { exportSession } from '../../../aiRuntime/core/sessionExportCore';
// info 导出前脱敏（凭据、邮箱、用户目录、绝对路径、私网地址）
import { anonymizeExport } from '../../../aiRuntime/core/exportAnonymizeCore';
// info 外发闸：导出出口统一做凭据识别与处置
import { guardOutbound } from '../../../aiRuntime/core/outboundGuardCore';
// info 会话文稿导出（DOCX / XLSX / PPTX 字节装配）
import {
  anonymizeDocMessages,
  buildSessionDocx,
  buildSessionPptx,
  buildSessionXlsx,
  toHtmlSessionMessages,
} from '../../../aiRuntime/ide/docs/sessionDocExportCore';
// info 会话 HTML / EPUB 导出（单文件 HTML 与 EPUB 3 包）
import { exportSessionHtmlFile } from '../../../aiRuntime/ide/docs/htmlExportService';
import { exportSessionEpubFile } from '../../../aiRuntime/ide/docs/epubExportService';
// info 会话片段装配（脱敏、截断、有效期、定位锚点）与文件库
import {
  createClipPayload,
  createClipStore,
  formatClipLocator,
  type ClipAnchor,
} from '../../../aiRuntime/ide/docs/sessionClipCore';
import { parseSessionClipCommand } from '../../../aiRuntime/ide/docs/sessionClipCommandCore';
import {
  readSessionClip,
  sweepSessionClips,
  writeSessionClip,
} from '../../../aiRuntime/ide/docs/sessionClipStoreService';
// info 自定义分享脚本（受控目录加载，失败回退默认分享）
import {
  CUSTOM_SHARE_DIR_NAME,
  runCustomShare,
  type CustomShareResult,
} from '../../../aiRuntime/ide/docs/customShareCore';
import { createSharePackage } from '../../../aiRuntime/ide/share/sharePackageCore';
// info 系统朗读宿主（TTS，串行播放）
import { systemTtsHost } from '../../../aiRuntime/ide/voice/systemTtsHost';
// info 流式朗读会话取消（手动 /speak 抢占自动朗读，避免两路语音叠加）
import { cancelStreamingReadAloud } from '../../../aiRuntime/ide/voice/streamingReadAloudBridge';
// info TTS 引擎回退订阅（远端引擎失败回退系统语音时向窗口透出提示）
import { subscribeTtsFallback } from '../../../aiRuntime/ide/voice/systemTtsHost';
// info Markdown 朗读文本清洗
import { toSpeechText } from '../../../aiRuntime/ide/voice/speechText';
import { rewriteSpeechForReadAloud } from '../../../aiRuntime/ide/voice/speechRewriteRunner';
// info 朗读正文提取（跳过分析过程与思考块，只读外显内容）
import { extractSpeakableAssistantText } from '../../../aiRuntime/ide/voice/speakableReplyText';
// info 朗读分片
import { splitSpeechChunks } from './voiceRpc';
// info 语音文件转写（本地优先、云端回退）
import {
  describeVoiceTranscriptionError,
  transcribeVoiceFile,
} from '../../../aiRuntime/ide/voice/voiceFileTranscription';
// info 运行时调试包（事件/耗时/用量）
import { writeRuntimeDebugBundle } from '../../../aiRuntime/ide/chat/runtimeObservabilityHost';
// info 压缩/等待指标计数器（指标核对数据源）
import { readMetricsCounters } from '../../../aiRuntime/ide/stats/metricsCountersCore';
// info 浏览器命令指标（只读进程内窗口）
import { readBrowserCommandMetrics } from '../../../aiRuntime/ide/browser/browserMetricsCore';
// info LSP/SSH/DAP 连接错误归因与重连/降级指标（只读进程内窗口）
import { readConnectionObservabilitySnapshot } from '../../../aiRuntime/ide/observability/connectionObservabilityCore';
// info 指标核对纯函数（账本/事实/延迟/运行时事件）
import { buildMetricsAudit } from '../../../aiRuntime/ide/stats/metricsAuditCore';
// info 批准计划落盘（工作区 .yuna/plans）
import { saveApprovedPlanToWorkspace } from '../../../aiRuntime/ide/chat/planFileStore';
// info 历史 token 估算（/compact 释放量回显与轮末压缩阈值判定）+ usage 锚定口径
import {
  buildSnapcompactPersistPayload,
  computeCompactTokenLimit,
  estimateHistoryTokens,
  estimateHistoryTokensAnchored,
  normalizeCompactStatePersistEntry,
  toSummaryCache,
  type CompactStatePersistEntry,
  type SnapcompactPersistPayload,
  type TokenEstimateContext,
  MIN_GAIN_COMPACTION_RATIO,
} from '../../../aiRuntime/ide/chat/chatContextCore';
// info yuna 独立附件原语（粘贴/拖拽落 yuna 附件目录，与 aiRuntime 附件体系解耦）
import {
  copyYunaDroppedFile,
  getYunaAttachmentDir,
  writeYunaAttachmentBuffer,
} from './yunaImageAttachmentCore';
import { issueYunaAttachmentIdentity, readYunaAttachmentByIdentity } from './yunaComposerAttachmentRegistry';
import {
  appendComposerAttachmentUpload,
  beginComposerAttachmentUpload,
  cancelComposerAttachmentUpload,
  finishComposerAttachmentUpload,
} from './composerAttachmentUpload';
import {
  cancelYunaDshFileUploadRequest,
  DshFileUploadError,
  uploadYunaDshFileRequest,
} from '../../../aiRuntime/ide/plugins/cordis/services/dshFileUploadBridge';
import { parseIdeComposerMode } from '../../../aiRuntime/ide/chat/chatModeCore';
// info history:// 数据源接线（会话快照 → internal-URL 历史提供方）
import { createHistoryRecordProvider } from '../../../aiRuntime/ide/chat/ideXdevProvidersCore';
import { setHistoryRecordProvider } from '../../../aiRuntime/ide/chat/ideHistoryUrlCore';
// info 读取出口净化：载荷出主进程前移除思考完整性字段（渲染侧仅消费正文）
import { stripReasoningIntegrityFromPayloadJson } from '../../../aiRuntime/ide/chat/structuredAssistantCore';
// info 轮次思考落库提取：从结构化载荷 reasoning 还原本轮思考纯文本
import { extractTurnThinking } from '../../../aiRuntime/ide/chat/thinkingPersistCore';
// info agent:// 写投递信号seam（IRC 总线 + 发送提供方 + 跨实例提供方）。
import { setCrossInstanceProvider, setIrcSendProvider } from '../../../aiRuntime/ide/chat/ideAgentUrlCore';
// info memory:// 多后端寻址装配。
import { setMemoryUrlProvider, setMemorySessionRegistry } from '../../../aiRuntime/ide/chat/ideMemoryUrlCore';
import { setSchemeHostMemoryBackendReader } from '../../../aiRuntime/ide/chat/ideUrlPromptDocs';
import { migrateLocalArtifactsForOptions } from '../../../aiRuntime/ide/chat/ideLocalUrlCore';
import { resolveMemoryBackend } from '../../../aiRuntime/ide/memory/resolveMemoryBackend';
import { findMnemopiHitById, listMnemopiIds } from '../../../aiRuntime/ide/memory/mnemopiBackend';
// info IRC 进程总线 + agent 注册表装配
import { IrcBus, isIrcEnabled } from '../../../aiRuntime/ide/irc/ircBusCore';
// info 停滞等待者守卫：空闲维护时兜底检查（轮次结束时已即时检查，守卫按对去重）
import { runStalledWaiterGuard } from '../../../aiRuntime/ide/irc/stalledWaitersHost';
import { IrcBridgeCore } from '../../../aiRuntime/ide/irc/ircBridgeCore';
import { resolveIrcBroadcastGate } from '../../../aiRuntime/ide/irc/ircBroadcastGuardCore';
// info 跨实例 mesh 宿主（按设置与项目目录接入；失败保持单实例总线）
import {
  ensureAgentMeshWired,
  getAgentMeshPeer,
  getAgentMeshPid,
  listAgentMeshPeers,
  readAgentMeshPeerOutput,
} from '../../../aiRuntime/ide/irc/meshHost';
// info 跨实例任务消息开关与实例视图
import {
  isTaskCrossInstanceEnabled,
  toCrossInstancePeerView,
} from '../../../aiRuntime/ide/irc/crossInstanceCore';
import { AgentRegistryCore } from '../../../aiRuntime/ide/registry/agentRegistryCore';
// info 补丁应用结果的对话脚注策略（成功不写脚注，仅失败汇总）
import { resolveApplyFootnotes } from './agentApplyFootnoteCore';
// info 进程级暂停门动作（pause / resume / pauseStatus；独立模块承载，避免膨胀本文件）
import { handlePauseRpcAction } from './chatPauseRpc';
import { agentPauseGate } from '../../../aiRuntime/core/pause/agentPauseGate';
import {
  countLiveSteered,
  readRpcAsyncSettlement,
  resolveAbortToolDisposition,
  resolveRewindMode,
} from './rpcProtocolCompatCore';
// info 记忆抽取结算决策（failed 不推进基线，下轮重抽）
import { shouldAdvanceMemoryExtractionBaseline } from '../../../aiRuntime/ide/chat/memoryExtractionCore';
// info 会话 JSONL 存储迁移（首次启动把既有快照消息线性补链回填为磁盘 JSONL）
import {
  appendBranchEntry,
  appendBudgetTrimEntry,
  appendCompactionEntry,
  appendContextNotesEntry,
  appendCustomEntry,
  appendMessageEntry,
  appendNewContextBoundary,
  appendRewindRemounts,
  baseSessionFilePath,
  cacheThreadSessionEntries,
  getCachedSessionEntries,
  loadSession,
  migrateSnapshotToJsonl,
  readSessionEntries,
  removeMessageEntry,
  sessionFilePath,
  syncSnapshotToJsonl,
  type SessionStoreMessage,
  type SessionThreadMeta,
} from '../../../aiRuntime/ide/session/sessionStoreCore';
// info 会话删除后失效 entries 缓存，避免删除后仍命中旧快照；header 仅只读按需取用
import {
  getCachedSessionHeader,
  invalidateSessionEntriesCache,
  readSessionHeader,
  type SessionSpend,
} from '../../../aiRuntime/ide/session/sessionJsonlCore';
// info fork 新会话语义：按分支锚点复制为独立会话，写失败回退且不破坏来源会话
import { createForkSession, planForkSession } from '../../../aiRuntime/ide/session/forkSessionCore';
// info fork 记忆保留起点：从 fork header 推导记忆抽取边界，跳过复制自父会话的 transcript
import { deriveForkMemoryRetentionStart } from '../../../aiRuntime/ide/session/forkMemoryRetentionCore';
// info 历史消息游标分页（文件流式分页 + 非法游标显式报错）
import {
  decodeSessionMessageCursor,
  encodeSessionMessageCursor,
  loadSessionMessagesPage,
  SessionMessageCursorError,
} from '../../../aiRuntime/ide/session/sessionLoaderCore';
// info 会话删除联动清理视图破坏索引，避免同路径会话复用命中旧偏移
import { removeViewBreakIndex } from '../../../aiRuntime/ide/session/sessionViewBreakIndex';
// info 分支树等价层（#33）：切分支收集 + LLM 摘要生成（注入回调走 aux 通道）
import {
  collectEntriesForBranchSummary,
  generateBranchSummary,
} from '../../../aiRuntime/ide/session/branchTreeCore';
// info 会话分支图投影：把条目树压缩为渲染层布局数据（分支计数 + 活动 leaf）
import {
  buildSessionGraph,
  type SessionGraphPayload,
} from '../../../aiRuntime/ide/session/sessionGraphCore';
// info 日期/工作目录 journal：仅变化时注入，恢复后沿用历史记录
import {
  DATE_CWD_JOURNAL_CUSTOM_TYPE,
  type DateCwdJournalEntry,
} from '../../../aiRuntime/ide/session/dateCwdJournalCore';
import {
  resolveThreadDateCwdJournal,
  resetDateCwdJournalState,
} from '../../../aiRuntime/ide/session/dateCwdJournalHost';
// info 会话空闲维护（内存索引轻量清理；不触碰落盘写链；切换/新建/删除统一作废旧代际）
import {
  applySessionIdleFocusChange,
  disposeSessionIdleMaintenance,
  noteSessionIdleActivity,
  noteSessionIdleSettled,
} from '../../../aiRuntime/ide/session/sessionIdleMaintenanceHost';
// info 会话目录恢复：记录目录缺失/移动时在当前目录恢复，并按一次性迁移重建索引
import { resolveSessionCwdRecovery } from '../../../aiRuntime/ide/session/sessionReloadCore';
// info 工作区文件索引根迁移重建（目录恢复后只重建一次）
import { rebaseWorkspaceFileIndex } from '../../../aiRuntime/ide/chat/workspaceFileIndexSingleton';
// info 会话 JSONL 通用写入（guarded 追加：model_mention 授权条目落库用）
import { appendEntriesGuarded } from '../../../aiRuntime/ide/session/sessionJsonlCore';
// info 会话 entry 类型与推断（model_mention 条目形状 + 当前分支 leaf 推断）
import {
  buildBranch,
  inferLeaf,
  readTaskStepProgress,
  TASK_STEPS_PROGRESS_TYPE,
  TASK_STEPS_PROGRESS_VERSION,
  type MessageEntry,
  type ModelMentionEntry,
  type SessionEntry,
} from '../../../aiRuntime/ide/session/sessionEntriesCore';
import { planTrailingReexpand } from '../../../aiRuntime/ide/chat/nativeCompaction/remoteCompactionReplayCore';
// info 模型提及授权伪名形状（落库前校验，防写出读端必丢的非法条目）
import { MODEL_MENTION_AGENT_RE } from '../../../aiRuntime/core/modelMentionCore';
// info 结构化内容块类型（持久层唯一定义；消息记录与发送路径共用）
import type { MessageContentBlock } from '../../../aiRuntime/ide/session/sessionMessageBlocksCore';
// info 会话文件维护（磁盘扫描 → GC 判定 → 续跑规划；活跃线程由在途写入判定）
import { runSessionMaintenance } from '../../../aiRuntime/ide/session/sessionMaintenanceHost';
// info 会话 blob 清理：删除会话后回收无引用 blob（写保护窗口内延迟）
import { scheduleSessionBlobCleanup } from '../../../aiRuntime/ide/chat/blobGcService';
// info 当前视图折叠（JSONL 权威读取时按 compaction/branch 折叠为当前视图）
import {
  collectArchivedMessageIds,
  deriveCurrentView,
  deriveTranscriptView,
  mergeHydratedThreadMessages,
} from '../../../aiRuntime/ide/session/sessionContextCore';
// info provider 内容拒绝落盘：真实拒绝写会话 custom 条目，普通失败不写
import { appendProviderRefusalMark } from '../../../aiRuntime/ide/session/providerRefusalHost';
// info 拒绝分类：成功流中以 stopType/stopReason 判定真实内容拒绝
import { classifyProviderFailure } from '../../../aiRuntime/ide/session/providerRefusalCore';
// info 任务状态迁移合帧：500ms 窗口内同窗口只推一次 jobs_changed
import { JobChangeCoalescer } from '../../../aiRuntime/ide/chat/jobChangeCoalescerCore';
// info 空停结构化日志：携带线程/请求/模型/阶段耗时
import { formatEmptyStopLog } from '../../../aiRuntime/ide/chat/lapsCore';
// info 长任务回退原因：agent-loop 触发，统一 model_change fallback 字段
import { buildModelFallbackCause } from '../../../aiRuntime/ide/chat/runtimeFailureCore';
// info 压缩落盘核心（镜像原文 → 解析首个保留 entry → 追加压缩标记，两条压缩路径共用）
import {
  persistCompactionEntryCore,
  resolveFirstKeptEntryId,
} from '../../../aiRuntime/ide/chat/compactionPersistCore';
// info 压缩救援分隔线 + 节省账目（WS-AC 落库接线：分隔线消息构建/重复抑制/账目追加）
import {
  buildCompactionDividerMessage,
  isCompactionDividerMessage,
  suppressDuplicateDividers,
  type CompactionDivider,
  type CompactionDividerMethod,
  type CompactionDividerTrigger,
} from '../../../aiRuntime/ide/chat/compactionDividerCore';
import {
  applyCompactionSavings,
  type CompactionSavingsJournal,
} from '../../../aiRuntime/ide/chat/compactionSavingsCore';
// info 子 agent transcript 落盘 core（路径推导 + 注入式 appender）
import {
  createTranscriptAppender,
  getAgentTranscriptPath,
} from '../../../aiRuntime/ide/chat/subAgentTranscriptCore';
import { SUMMARY_HANDOFF_FORMAT_GUIDE } from '../../../aiRuntime/ide/chat/chatContextCore';
import {
  isImagePath,
  probeImageMeta,
  probeImageMetaFromPath,
} from './imageMetaUtil';
import {
  createDebouncedSync,
  deriveFinishedEntry,
  deriveStartedEntry,
  reconcileOrphanEntries,
  reconcileStaleEntriesOnFetch,
  type IdeAgentSessionEntry,
} from '../../../aiRuntime/ide/chat/agentSessionCore';
import { buildInverseUnifiedDiff } from '../../../aiRuntime/ide/chat/agentSnapshotCore';
import {
  deriveLifecycle,
  deriveSendInput,
  deriveWaitStatuses,
  type AgentSendInputParams,
} from '../../../aiRuntime/ide/chat/agentActionsCore';
import {
  getIdeTeamSessionSnapshot,
  getIdeTeamTurnSnapshots,
  markTeamTurnAssistantMessage,
  startTeamTurn,
  respondTeamPlanApproval,
  abortTeamSessionIfRunning,
  isTeamSessionRunning,
  removeIdeTeamSessionRecord,
  type IdeTeamSettings,
  type IdeTeamExpert,
} from '../../../aiRuntime/ide/team/ideTeamOrchestrator';
import { resolveTeamTurnFinalText } from '../../../aiRuntime/ide/team/teamTurnFinalText';
import {
  getBuiltinCatalogPayload,
  scanBuiltinTeamCatalogSync,
  type BuiltinTeamExpertDef,
} from '../../../aiRuntime/ide/team/builtinTeamCatalog';
// info 结构化日志（内置专家目录缺失等异常留痕）
import { aiLogger } from '../../../logger';
import {
  abortInteractionWaitersForThread,
  cancelPlanQuestionsForThread,
  listPendingInteractionsForThread,
  resolveFirstChunkGate,
  resolveMistakeLimit,
  resolvePlanQuestion,
  resolveToolApproval,
  resolveUserInput,
} from '../../../aiRuntime/ide/chat/agentInteractionCore';
// info 会话范围审批记忆（approve-for-session：线程删除时会话结束记忆失效）
import { clearSessionApprovals } from '../../../aiRuntime/core/tools/approvalSessionMemory';
// info 会话锚点：只读快照包装（跨会话索引消费）
import {
  resolveThreadArtifactsDir,
  toReadonlySnapshot,
} from '../../../aiRuntime/ide/registry/sessionAnchorCore';
// info 会话置顶：列表排序与状态持久化
import { loadPinnedSessionIds, setSessionPinned } from '../../../aiRuntime/ide/chat/sessionPinPersistence';
import { sortPinnedFirst } from '../../../aiRuntime/ide/chat/sessionPinCore';
// info 桌宠费用内核（会话费用聚合；价目取桌宠设置）
import { aggregateLastTurnUsage, aggregateThreadUsage, buildPeakContext } from '../../../petDesktop/petUsageCost';
import {
  queryCostDashboard,
  stopCostDashboardQuery,
} from '../../../aiRuntime/ide/stats/statsQueryWorkerClient';
// info 范围用量查询客户端：缓存/单飞/停止/超时与 side channel 归属统一走 statsQueryCore
import {
  queryUsageStatsRange,
  stopUsageStatsRange,
} from '../../../aiRuntime/ide/stats/statsRangeClient';
import { readUsageStatsVersion } from '../../../aiRuntime/ide/stats/usageStatsPush';
import { getPetSettingsStore } from '../../../petDesktop/petSettingsStore';
// info 桌宠任务面板聚合（跨工作区分组 + 运行态标记纯函数）
import { buildPetTaskGroups } from '../../../petDesktop/petTaskGroups';
// info 桌宠专属线程识别（内部对话不进普通任务列表）
import { isPetChatThreadId } from '../../../petDesktop/petThreadConstants';
// info cfg:// 写审批回执（三态：once/session/deny）+ 待审批查询（E2E/外部回执）
import { listPendingCfgApprovals, resolveCfgApproval } from '../../../aiRuntime/ide/chat/ideCfgApprovalHostCore';
import type { CfgApproval } from '../../../aiRuntime/ide/chat/ideCfgApprovalCore';
// info 交互门持久化纯核（快照归一化/对账/合并两源；SP-1 断点续跑数据源）
import {
  findPendingGateRecordById,
  mergePendingInteractionSources,
  normalizePendingInteractionsMap,
  reconcilePendingInteractions,
  refreshPendingGateRecords,
  shouldFlushGateRefresh,
  type PendingGateRecord,
} from '../../../aiRuntime/ide/chat/gateResumeCore';
import {
  acceptFileHunkInWorkspace,
  applyChunkToWorkspace,
  revertFileHunkInWorkspace,
  clearThreadSnapshots,
  getSnapshotPreviousContent,
  keepSnapshots,
  listSnapshotPaths,
  revertAllToSnapshot,
  revertFileToSnapshot,
  seedSnapshot,
} from '../../../aiRuntime/ide/chat/agentSnapshotService';
import { settingsStore, readIdeSettingsFromDisk } from './settingsRpc';
import { resolvePromptContextSettings } from '../../../aiRuntime/ide/settings/promptSettingsResolveCore';
import { formatWorkspaceDirectoriesReport } from '../../../aiRuntime/ide/chat/workspaceDirsReport';
import { readIdeWorkspaceRoot, readIdeWorkspaceIdentity, registerIdentityMigrationSink } from './workspaceRpc';
import { parseWorkspaceFileContent, WORKSPACE_FILE_EXT } from './workspaceFileCore';
import { pruneStaleThreadModelOverrides } from './threadModelOverridePrune';
import { handleGoalCommand, isGoalCommandText } from '../../../aiRuntime/ide/goals/goalRpcHost';
import { ensureGoalRuntimeForThread, peekGoalModeStateForThread } from '../../../aiRuntime/ide/goals/goalModeHost';
import {
  endGuidedGoalInterview,
  startGuidedGoalInterview,
} from '../../../aiRuntime/ide/goals/guidedGoalInterviewState';
import type {
  GoalContinuationActivityMessage,
  GoalModeState,
} from '../../../aiRuntime/ide/goals/goalModeCore';
import {
  createContinuationScheduler,
  goalContinuationActivity,
  GoalContinuationProgressRegistry,
  shouldScheduleContinuation,
} from '../../../aiRuntime/ide/goals/goalContinuation';
// info 通用续跑：结束边界富信号 / 守卫链 / 原因类型 / 设置解析 / judge 执行体 / 未完成 todo 读取
import {
  classifyTurnCompletion,
  isContinuationChannelOpen,
  isEmptyStopTurn,
  isPlanAwaitingDecision,
  resolveContinuationReason,
  type ContinuationGuardContext,
  type ContinuationReason,
  type TurnCompletionSignal,
} from '../../../aiRuntime/ide/chat/continuationCore';
import { runUnexpectedStopJudge } from '../../../aiRuntime/ide/chat/continuationJudgeRunner';
// info 用户「继续」原生续跑：识别未被回答的原始 prompt 与需丢弃的截断空助手轮
import {
  resolveTurnResumePlan,
  type ResumeTurnMessage,
} from '../../../aiRuntime/ide/chat/turnResumeCore';
// info 原生续跑上下文构造：只剔除截断轮，保留原始 prompt 原样（不新增用户消息）
import { buildNativeResumeMessages } from '../../../aiRuntime/ide/chat/chatContinuationCore';
import {
  createLongTaskProgressState,
  observeLongTaskRound,
  resetLongTaskProgressState,
  resolveAdaptiveContinuationMaxRounds,
  type LongTaskProgressState,
} from '../../../aiRuntime/ide/chat/longTaskGovernorCore';
// info provider 特殊停止恢复（pause_turn / DSML 标记泄漏）与一次意外停 nudge 门控
import {
  createProviderStopRecoveryState,
  observeProviderStop,
  resetProviderStopRecoveryState,
  type ProviderStopRecoveryState,
} from '../../../aiRuntime/ide/chat/providerStopRecoveryCore';
import {
  createUnexpectedStopNudgeState,
  detectContinuationPromise,
  markUnexpectedStopNudgeDispatched,
  resetUnexpectedStopNudgeState,
  shouldJudgeUnexpectedStop,
  type UnexpectedStopNudgeState,
} from '../../../aiRuntime/ide/chat/unexpectedStopNudgeCore';
import {
  orderFallbackCandidates,
  pickFallbackModel,
  resolveFallbackChain,
  retryFallbackAdmits,
} from '../../../aiRuntime/ide/chat/fallbackChainCore';
// info 末轮「向用户提问」判定（等待用户答复时不自动续跑，避免自问自答空转）
import { isAwaitingUserAnswer } from '../../../aiRuntime/ide/chat/awaitingUserAnswerCore';
// info 运行期产物 TTL 清理（工具产物/临时目录按保留期淘汰，记忆目录豁免）
import { selectTtlVictims } from '../../../aiRuntime/ide/chat/ttlCleanupCore';
// info 临时媒体文档回收（TTL + 容量上限；失败不影响主流程）
import { cleanupWorkspaceTempDocuments } from '../../../aiRuntime/ide/chat/tools/readMedia/readMediaIntegration';
// info 线程保留治理（超保留数线程降级为归档引用，原文写入归档文件可回读）
import {
  planThreadDowngrade,
  selectThreadsToDowngrade,
} from '../../../aiRuntime/ide/chat/threadRetentionCore';
import { writeThreadArchive } from '../../../aiRuntime/ide/chat/threadArchiveCore';
// info 待办持久化恢复（工作区待办文件 → 内存态）
import { loadTodoList } from '../../../aiRuntime/ide/chat/todoPersistenceCore';
import { restoreTodos } from '../../../aiRuntime/ide/chat/todoCore';
// info 轮末循环护栏（流多次假死视为原地空转，阻断自动续跑）
import { evaluateLoopGuard, shouldRedirectThinkingLoop, THINKING_LOOP_REDIRECT_NUDGE } from '../../../aiRuntime/ide/chat/loopGuardCore';
import { getTodos } from '../../../aiRuntime/ide/chat/todoCore';
// info 正文内联 edit 载荷检测（通用续跑 inline-edit 原因判据）
import { extractInlineSloppyEditPayloads } from '../../../aiRuntime/ide/chat/inlineSloppyEditCore';
import {
  readIdeIdentityForWindow,
  readIdeRootForWindow,
  registerWindowRootIfVacant,
} from './workspaceWindowRoots';
import {
  readRefsForIdentityWithFile,
  readWorkspaceSnapshotV2,
  resolveWorkspaceIdentityPreference,
} from './workspaceSnapshot';

/**
 * 线程归属工作区身份键（参考根/只读白名单与线程作用域同口径）：
 * 线程绑定身份优先（创建时按调用窗口身份写入），回落调用窗口身份，最后全局身份。
 */
function resolveThreadWorkspaceIdentity(
  snapshot: IdeChatSnapshot,
  threadId: string,
  yunaWinId?: string,
): string | null {
  return resolveWorkspaceIdentityPreference({
    bound: snapshot.threads.find((t) => t.id === threadId)?.workspaceRoot,
    windowIdentity: readIdeIdentityForWindow(yunaWinId),
    globalIdentity: readIdeWorkspaceIdentity(),
  });
}

// IDE 会话持久快照是 DSH 工作区成员与运行态的主进程权威来源。
registerDshWorkspaceSessionProvider({
  list() {
    const running = new Set(getIdeRunningTurnSummaries().map((item) => item.threadId));
    return readSnapshot()
      .threads.filter((thread) => !thread.parentThreadId)
      .map((thread) => ({
        sessionId: thread.id,
        identity: thread.workspaceRoot ?? null,
        running: running.has(thread.id),
        updatedAt: thread.updatedAt,
      }));
  },
  async listActivity(sessionId) {
    return listDshSessionActivities(sessionId);
  },
  async stopActivity(sessionId) {
    try {
      const result = await runChatRpcAction('chat:abort', [{ threadId: sessionId }], '');
      if (!result.ok) {
        console.warn(`[dsh-workspace] 归档停止回合失败: ${sessionId} ${result.error || ''}`);
      }
    } catch (error) {
      console.warn(`[dsh-workspace] 归档停止回合异常: ${sessionId}`, error);
    }
    try {
      stopSubAgentTasksForThread(sessionId, '会话已归档');
    } catch (error) {
      console.warn(`[dsh-workspace] 归档停止子智能体失败: ${sessionId}`, error);
    }
    try {
      getIdeAsyncJobManager()?.cancelAllForThread(sessionId, '会话已归档');
    } catch (error) {
      console.warn(`[dsh-workspace] 归档停止后台任务失败: ${sessionId}`, error);
    }
    try {
      const { ideSchedulerService } = await import('../scheduler/IdeSchedulerService');
      const tasks = await ideSchedulerService.listTasks();
      for (const task of tasks) {
        if (task.enabled && task.threadId === sessionId) {
          await ideSchedulerService.setEnabled(task.id, false);
        }
      }
    } catch (error) {
      console.warn(`[dsh-workspace] 归档停止定时提醒失败: ${sessionId}`, error);
    }
  },
});

/**
 * 汇总某会话尚未结束的工作，供 DSH 归档准入与确认框展示。
 * @param sessionId 会话 id
 * @returns 按活动族分组的未结束工作
 */
async function listDshSessionActivities(sessionId: string): Promise<readonly DshWorkspaceActivity[]> {
  /** 当前会话的活动族 */
  const activities: DshWorkspaceActivity[] = [];
  if (
    getIdeRunningTurnSummaries().some((item) => item.threadId === sessionId)
    || isTeamSessionRunning(sessionId)
    || isTerminalAcpTurnActive(sessionId)
  ) {
    activities.push({ kind: 'turn' });
  }
  /** 仍在运行或等待输入的未驻留子智能体 */
  const subagents = listSubAgentSnapshotViews(sessionId).filter(
    (view) => (view.status === 'running' || view.status === 'waiting_input') && view.parked !== true,
  );
  if (subagents.length > 0) {
    activities.push({
      kind: 'subagent',
      items: subagents.map((view) => ({ id: view.id, label: view.title || view.id })),
    });
  }
  /** 当前线程运行中的后台任务 */
  const jobs = listRunningAsyncJobViewsForThread(sessionId);
  if (jobs.length > 0) {
    activities.push({
      kind: 'job',
      items: jobs.map((job) => ({ id: job.id, label: job.label || job.id })),
    });
  }
  try {
    /** 绑定到当前会话且已启用的定时提醒 */
    const { schedulerTaskStore } = await import('../scheduler/schedulerStore');
    const scheduled = (await schedulerTaskStore.list()).filter(
      (task) => task.enabled && task.threadId === sessionId,
    );
    if (scheduled.length > 0) {
      activities.push({
        kind: 'schedule',
        items: scheduled.map((task) => ({ id: task.id, label: task.name || task.id })),
      });
    }
  } catch (error) {
    console.warn(`[dsh-workspace] 读取归档定时提醒活动失败: ${sessionId}`, error);
  }
  return activities;
}

/**
 * 参考项目根清单（多根工作区）：agent 读白名单/glob-grep 候选/工具提示数据源。
 * info 按线程归属身份键取 refs（与 workspaceRoot 同口径）：editor 独立窗口下窗口身份不同于全局身份，
 * info 用全局身份取 refs 会恒为空清单，模型因此读不到用户已添加的参考项目。
 */
function resolveReferenceRoots(
  identity: string | null | undefined,
  workspaceRoot?: string | null,
): string[] {
  const base = identity ? readRefsForIdentityWithFile(readWorkspaceSnapshotV2(), identity) : [];
  // info 额外工作区目录（workspace.additionalDirectories）并入参考根：只读寻址同口径，写权限沿用 referencesEditable 门禁
  const extraDirs = resolvePromptContextSettings(workspaceRoot).additionalDirectories;
  if (extraDirs.length === 0) {
    return base;
  }
  const seen = new Set(base);
  const merged = [...base];
  for (const dir of extraDirs) {
    const resolved = path.resolve(dir);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      merged.push(resolved);
    }
  }
  return merged;
}

/** 参考项目可写门禁（与 fs 写通道同语义：agent.referencesEditable 全局开关；缺省开启——参考项目与主项目对等，仅显式关闭才禁写） */
function isReferencesEditableEnabled(): boolean {
  const stored = readIdeSettingsFromDisk();
  const agent = stored?.agent;
  if (!agent || typeof agent !== 'object' || Array.isArray(agent)) {
    return true;
  }
  return (agent as Record<string, unknown>).referencesEditable !== false;
}
import {
  resolveSearchSource,
  searchSessionHistory,
  type SessionSearchMessage,
} from '../../../aiRuntime/ide/chat/sessionSearchCore';
import {
  computeThreadCacheMetrics,
  purgeThreadUsage,
  readAgentLineByDay,
  readThreadTurnContextMetrics,
  readUsageStatsRange,
  recordAgentLineDelta,
  recordToolApprovalUsageFragment,
} from '../../../aiRuntime/ide/chat/usageStatsService';
// info cache_control 拒绝学习（端点拒绝 prompt cache 时闩锁，后续该模型退化为无断点请求）
import {
  isCacheControlRejectionError,
  markCacheControlRejected,
} from '../../../aiRuntime/ide/chat/anthropicCacheCore';
// info 门记录持久化 sink 注入接口 + 恢复态门两段式续跑（模块初始化调用，SP-1）
import {
  closeSubAgentTask,
  generateBranchSummaryText,
  generateIdeSideContextDigest,
  generateIdeSideSummaryText,
  generateIdeThreadTitle,
  getSubAgentTaskStatus,
  hasRunningIdeTurn,
  isSubAgentTaskActive,
  resumeIdeTurnFromGate,
  sendSubAgentTaskInput,
  setAbortReconcileSink,
  setPendingGateSink,
  stopSubAgentTasksForThread,
} from '../../../aiRuntime/ide/chat/ideChatService';
import type { AgentWaitStatus } from '../../../aiRuntime/ide/chat/agentActionsCore';
// info 编码 CLI ACP 绑定类型（T20 会话锁定；与渲染层/服务层共享同一类型源）
import type { CodeCliAcpBinding } from '../../../../../shared/types/codeCliAcp';
import type { AcpUsageSnapshot } from '../../../codeCliAcp/acpUsageCostCore';
// info 结构化助手消息解析（工具计数与空判定）+ 可读轨迹展开（规划上下文组装）
import {
  flattenStructuredAssistantText,
  isStructuredAssistantMessage,
  parseAgentAssistantPayload,
  parseAgentAssistantPayloadRepaired,
  stringifyAgentAssistantPayload,
  type AgentAssistantToolPart,
} from '../../../aiRuntime/ide/chat/structuredAssistantCore';
// info 快照持久化核心（防抖 + 原子写入 + 崩溃恢复；旧路径开关保留）
import {
  computeThreadMessageSignature,
  diffThreadMessageChanges,
} from '../../../aiRuntime/ide/chat/chatPersistCore';
import {
  createSessionSnapshotPersist,
  readJsonFileWithRecovery,
  resolveSessionSnapshotPersistMode,
  type SessionSnapshotEnvelope,
} from '../../../aiRuntime/ide/session/sessionSnapshotPersistCore';
// info 跨窗口广播（标题升级后通知全部 async 窗口刷新）
import {
  broadcastToYunaWindows,
  getYunaWindowById,
  getYunaWindowKindById,
} from '../../../routerWin/ide/yunaAppWindow';
// info 用户中止闸门（中止后一切自主开轮暂停，直到用户显式发消息）
import {
  clearAutoResumeFence,
  isAutoResumeFenced,
  setAutoResumeFence,
} from '../../../aiRuntime/ide/chat/autoResumeFence';
// info 进行中轮次实时快照（窗口重进 / 切回会话时恢复正文本地无缓冲的内容）
import {
  beginLiveTurn,
  clearLiveTurnSnapshot,
  readLiveTurnSnapshot,
} from '../../../aiRuntime/ide/chat/liveTurnSnapshotStore';
// info 侧栏线程摘要（签名指纹 + LRU 缓存 + diff 统计 + 副标题提取）
import {
  isTimestampToday,
  pruneSummaryCache,
  summarizeThreadForSidebarWithMeta,
} from './threadListSummary';
// info 会话变更跨窗口广播（删除/重命名/置顶等写入口统一通知，侧栏分组与其它窗口据此刷新）
import { broadcastThreadsChanged } from './threadChangeBroadcast';
// info 会话末轮状态推导（真实消息终态 + 启动中断恢复标记；列表徽标数据源）
import { deriveThreadTurnStatus, type ThreadTurnStatus } from './threadTurnStatusCore';
// info 线程列表稳定版本（id/updatedAt/消息摘要有界聚合；增量与全量校准共用）
import {
  computeThreadListVersion,
  computeThreadRowVersion,
  isThreadVersionUnchanged,
  parseThreadVersionHints,
  type ThreadVersionHint,
} from './threadListVersion';
// info 恢复态门响应组装（respond 载荷 → 续跑响应；SP-1）
import { buildGateResumeResponse } from '../../../aiRuntime/ide/chat/gateResumeCore';
// info 后台任务接线（auto-background 结果投递 + steer 续跑）：装配 sink 与线程运行态查询
import {
  dropFollowUpsForThread,
  enqueueFollowUpAndWaitIdle,
  fireSteer,
  getAsyncDeliveryEpoch,
  getIdeAsyncJobManager,
  hasPendingFollowUps,
  hasRunningAsyncJobsForThread,
  initIdeAsyncJobs,
  listRunningAsyncJobViewsForThread,
  requestAsyncResultIdleFlush,
  resetAsyncDeliveryForThread,
  type BuiltAsyncNotifyMessage,
  type BuiltAsyncResultMessage,
  type IdeFollowUpEntry,
} from '../../../aiRuntime/ide/chat/ideAsyncJobs';
// info 后台任务日志（进程重启后中断回执）：落盘记录 + 启动恢复规划
import { createAsyncJobJournal } from '../../../aiRuntime/ide/chat/asyncJobJournalCore';
import { createFileJournalStorage } from '../../../aiRuntime/ide/chat/asyncJobJournalFile';
import {
  restoreWorkerAsyncJobs,
  setWorkerAsyncJobJournal,
} from '../../../aiRuntime/ide/chat/workerAsyncJobRegistry';
// info DAP 用户插件根注入（配置层不直接依赖 electron）
import { setDapUserPluginsRoot } from '../../../aiRuntime/ide/dap/dapConfigCore';
// info 投递消息身份常量（系统事件通知；落库 meta 与渲染层标注共用）
import { ASYNC_RESULT_ORIGIN } from '../../../aiRuntime/ide/chat/asyncResultMessage';
// info 异步通知投递消息身份常量（notify 命中批次；落库 meta 与渲染层标注共用）
import { ASYNC_NOTIFY_ORIGIN } from '../../../aiRuntime/ide/chat/asyncNotifyMessage';
// info 消息等待队列纯逻辑（FIFO 入队 + 重排/删除/取出 + 终止全量取出 + 重启盾位对账）
import {
  enqueueItem,
  reconcileOnLoad,
  removeItem,
  reorderItems,
  selectThreadsWithDrainableHead,
  takeItem,
  takeQueued,
  type IdeChatQueueItem,
} from '../../../aiRuntime/ide/chat/ideChatQueue';
import {
  applyIdeChatQueueAction,
  type IdeChatQueueAction,
} from '../../../aiRuntime/ide/chat/ideChatQueueActions';

// info 队列排空看门狗与在飞重试状态：提前声明，避免启动调度在声明前触发导致 TDZ
const QUEUE_DRAIN_WATCHDOG_MS = 2000;
let queueDrainWatchdogTimer: ReturnType<typeof setInterval> | null = null;
const queueInflightRetriesByThread = new Map<string, number>();
const QUEUE_INFLIGHT_RETRY_MAX = 40;
const QUEUE_INFLIGHT_RETRY_MS = 250;

/** 从 unified diff 文本解析目标相对路径（+++ b/<path> 行；/dev/null 返回 null） */
function extractDiffRelPath(chunk: string): string | null {
  for (const line of chunk.split('\n')) {
    if (line.startsWith('+++ ')) {
      const raw = line.slice(4).trim();
      if (!raw || raw === '/dev/null') {
        return null;
      }
      // info 剥离 a/ 前缀与时间戳后缀
      const stripped = raw.replace(/^b\//, '').replace(/\t.*$/, '').trim();
      return stripped || null;
    }
  }
  return null;
}

/**
 * 任意行文本回写最后一条助手消息（结构化消息追加 text part，纯文本消息原样追加）
 * 畸形包络（历史脏数据：合法包络 + 尾部裸文本）经修复性解析追加进前缀包络；
 * 修复也失败时放弃追加并告警，禁止裸拼继续恶化 JSON（裸拼会让渲染层整条原文直出）
 */
function appendLineToLastAssistant(threadId: string, line: string): void {
  const snapshot = readSnapshot();
  const msgs = snapshot.messages[threadId];
  if (!msgs || msgs.length === 0) {
    return;
  }
  const last = msgs[msgs.length - 1];
  if (!last || last.role !== 'assistant') {
    return;
  }
  const parsed =
    parseAgentAssistantPayload(last.content) ??
    parseAgentAssistantPayloadRepaired(last.content);
  if (parsed) {
    parsed.parts.push({ type: 'text', text: line });
    last.content = stringifyAgentAssistantPayload(parsed);
  } else if (isStructuredAssistantMessage(last.content)) {
    aiLogger.warn(
      `[ide-chat] 脚注追加放弃：畸形结构化消息不可修复 threadId=${threadId}`,
    );
    return;
  } else {
    last.content += line;
  }
  writeSnapshot(snapshot);
}

/**
 * 补丁应用脚注回写最后一条助手消息。
 * 脚注内容由 resolveApplyFootnotes 决定：成功应用不写脚注，仅失败落一条汇总。
 * @param failures 失败清单（path 缺失以 (unknown) 占位）
 */
function appendApplyFootnoteToLastAssistant(
  threadId: string,
  failures: Array<{ path: string; reason: string }>,
): void {
  for (const line of resolveApplyFootnotes(failures)) {
    appendLineToLastAssistant(threadId, line);
  }
}

/** 统计 diff chunk 的增删行数（+/- 前缀行，排除 +++/--- 头），用量面板行数增量数据源 */
function countDiffLineDelta(chunk: string): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const line of chunk.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) {
      continue;
    }
    if (line.startsWith('+')) {
      add += 1;
    } else if (line.startsWith('-')) {
      del += 1;
    }
  }
  return { add, del };
}

/** 线程摘要（形状与渲染层 ThreadInfo 契约一致） */
interface IdeChatThread {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  previewCount: number;
  hasUserMessages: boolean;
  /** 标题来源（titleSource 状态）：manual 手动重命名后自动命名不再覆盖 */
  titleSource?: 'auto' | 'manual';
  /** 线程级 token 用量累计（侧栏用量徽标数据源） */
  tokenUsage?: { inputTokens: number; outputTokens: number; totalTokens?: number };
  /** 线程触碰文件表（relPath → 最近触碰时间；文件数徽标数据源） */
  fileStates?: Record<string, number>;
  /** 线程级模型覆盖（线程记忆的模型条目 id；缺省回落全局默认模型） */
  modelId?: string;
  /** DSH sessions 的 agentPreset 摘要投影（只记录宿主接受的预设 id）。 */
  dshAgentPreset?: string;
  /** 进入计划模式前的会话模型（退出时恢复；非计划态缺省） */
  planPreviousModelId?: string;
  /** 线程归属工作区根（按工作区 scope 存取线程；null=无工作区时段创建） */
  workspaceRoot?: string | null;
  /** 线程来源表面（edgeBrowser=Edge 独立浏览器窗口会话；窗口关闭后仍按该来源分流动作） */
  originKind?: 'edgeBrowser';
  /** fork 来源会话 id（父指针；普通会话缺省） */
  parentSessionId?: string;
  /** 侧边对话父主会话线程 id（侧边对话线程专用；普通会话缺省，且带此字段的线程不进入主会话列表） */
  parentThreadId?: string;
  /** fork 分支锚点 entry id（来源会话中保留的最后一条 entry） */
  forkedFromEntryId?: string;
  /** fork 时间（毫秒；普通会话缺省） */
  forkedAt?: number;
}

/** 消息记录（形状与渲染层 ChatMessage 契约一致；parts 承载图片/文件引用元数据，blocks 承载落库引用块） */
interface IdeChatMessage {
  id: string;
  /** DSH 提交关联标识，供客户端把持久用户消息关联回本地提交回显。 */
  dshRequestId?: string;
  role: 'user' | 'assistant';
  content: string;
  /** 部分落盘轮的终态标记（failed/aborted）；正常完成轮无此字段（渲染层据其渲染失败态与重试） */
  status?: 'failed' | 'aborted';
  /** 本轮思考纯文本（流事件累计；渲染层据此渲染历史折叠块，旧数据缺省） */
  thinking?: string;
  parts?: unknown[];
  /** 结构化内容块（落库引用块回读；附件消息经 JSONL 权威恢复时携带，发送路径优先消费） */
  blocks?: MessageContentBlock[];
  /** 旁注标记（后台任务结果投递 / 上下文压缩提示 / 审查建议；渲染层据此渲染系统卡片而非普通用户气泡） */
  meta?: {
    asyncJob?: IdeChatAsyncJobMeta;
    /** 异步通知旁注（notify 命中批次系统事件卡；渲染层据此渲染系统卡而非普通用户气泡） */
    asyncNotify?: IdeChatAsyncNotifyMeta;
    compaction?: CompactionNoticeMeta;
    /** 分叉摘要卡数据（来源分支 + 正文 + 可选详情；渲染层据此渲染分支卡而非普通压缩卡） */
    branchSummary?: { fromId?: string; summary: string; details?: string };
    /** 手动 /compact 命令原文（仅展示，不进入模型上下文与压缩摘要） */
    compactCommand?: boolean;
    codecliAcp?: { cliId: string };
    /** 审查建议（分级旁注；渲染层渲染为审查卡片） */
    advisor?: {
      /** 分级旁注集合 */
      notes: Array<{ severity: string; text: string }>;
      /** 产出时间戳（毫秒） */
      at: number;
    };
    /** 语音讨论 Design Brief 卡片（仅当前线程持久化展示，不进入模型上下文） */
    voiceBrief?: DesignBrief;
    /** 助手回复由系统通知触发（后台任务投递轮的收尾确认）；渲染层据此标注来源 */
    systemEvent?: boolean;
    /** 侧栏对话起始上下文注入消息（仅首轮供给模型参考，不计为用户待答轮次） */
    sideContext?: boolean;
  };
  /** 轮次 usage 锚（最后一条 assistant 消息挂载；锚定历史计量数据源） */
  usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
  /** 是否在渲染层展示（false=仅注入模型上下文的隐藏通知；缺省 true） */
  display?: boolean;
}

/** 判定落库消息是否为压缩提示卡（budget 卡替换不堆叠用；与渲染层/纯核判定同构） */
function isIdeCompactionCard(message: IdeChatMessage | undefined): boolean {
  return message?.role === 'user' && message.meta?.compaction != null;
}

/** 线程结构化 plan（宽松承载渲染层 ThreadPlanDraft；sourcePath 供编辑器定位） */
interface IdeThreadPlan {
  title?: string;
  steps?: Array<{
    id: string;
    title?: string;
    description?: string;
    status?: string;
    targetFiles?: string[];
  }>;
  updatedAt?: number;
  sourcePath?: string;
  sourceRelPath?: string;
  [key: string]: unknown;
}

/** 持久化快照（electron-store 单键承载） */
interface IdeChatSnapshot {
  threads: IdeChatThread[];
  messages: Record<string, IdeChatMessage[]>;
  /** 全局 currentId（无窗口身份调用回退用） */
  currentId: string | null;
  /** 每窗口独立的焦点线程（多窗口互不串扰） */
  currentIdByWin: Record<string, string | null>;
  /** 每线程最新结构化 plan */
  plans: Record<string, IdeThreadPlan>;
  /** 每线程已执行 plan 的 pathKey 列表 */
  executedPlanKeys: Record<string, string[]>;
  /** 每线程计划模式/批准记录（恢复反向重放数据源；仅记录过的批准路径可注入执行参考） */
  planApprovals: Record<string, PlanApprovalRecord[]>;
  /** 每线程记忆抽取进度（hasExtracted + 抽取时消息总数 + 抽取时工具调用累计数） */
  memoryState: Record<
    string,
    { hasExtracted: boolean; extractedAt: number; toolCallsSince?: number }
  >;
  /** 每线程子 agent 会话快照（threadId → 条目；单 agent 场景 id=threadId） */
  agentSessions: Record<string, IdeAgentSessionEntry>;
  /** 每线程上下文压缩基线（summary 级别触发时记录；lastSummary 供跨轮复用摘要跳过 LLM） */
  compactState: Record<string, CompactStatePersistEntry>;
  /** 每线程压缩复用快照（preserve 落库 + 中止续压缩锚点；与 compactState 同链路持久化） */
  compactionReuse: Record<string, ThreadCompactionReuseState>;
  /**
   * user 消息「模型实际看到的字节」落库快照（messageId → 内容）。
   * 由 dispatchTurn 在轮首增强后回写；构建历史时按此回放历史 user 消息，
   * 使 @ 展开 + 模板 + 轮次上下文注入的字节跨轮稳定（护 provider 前缀缓存）。
   */
  modelContentByMessage?: Record<string, string>;
  /** 每线程 xd 挂载 notice 历史（resume 重播种源；保留最近 50 条） */
  xdevMountNotices?: Record<string, string[]>;
  /** 每线程技能抽取跨轮累计（completed=累计工具调用数 baseline=上次抽取基线） */
  skillToolState: Record<string, { completed: number; baseline: number }>;
  /** 子 agent 任务表持久化（threadId → 任务列表；registry 快照，重启恢复回放用） */
  subAgentTasks: Record<string, unknown>;
  /** 每线程挂起交互门记录（threadId → 门记录列表；SP-1 重启续跑数据源） */
  pendingInteractions: Record<string, PendingGateRecord[]>;
  /** 每线程消息等待队列（主进程权威；FIFO 待派发用户消息） */
  pendingQueues: Record<string, IdeChatQueueItem[]>;
  /** 会话级队列暂停标记（true=暂停自动出队；缺省未暂停） */
  pausedQueueThreads?: Record<string, boolean>;
  /** 每线程压缩节省账目（threadId → journal；分隔线徽标与设置页数据源） */
  compactionSavings?: Record<string, CompactionSavingsJournal>;
  /** 每线程编码 CLI ACP 绑定（T20 threadId:cliId 会话锁定；进程注册表/acpSessionId 重放恢复数据源） */
  codeCliAcpBindings: Record<string, CodeCliAcpBinding>;
  /** 每线程 ACP 会话累计用量快照（用量/成本回读与重载恢复基线） */
  codeCliAcpUsage: Record<string, AcpUsageSnapshot>;
  /** 待补偿丢弃轮标记（threadId → 已从快照移除但 JSONL 折叠未完成的 entry id，重载时过滤防复活） */
  pendingTurnDiscards?: Record<string, string[]>;
  /** IDE 线程作为 DSH 会话时消费的连续官方事件日志。 */
  dshSessionEvents?: Record<string, DshSessionEvent[]>;
  /** 无法通过持久边界校验的日志隔离区，阻止覆盖并保留诊断载荷。 */
  dshSessionEventIssues?: Record<string, DshSessionEventIssue>;
}

/** 工具调用计数（记忆抽取节奏数据源）：结构化消息按 tool parts 统计，旧文本消息回退 XML 标记正则 */
function countToolCallMarkers(messages: IdeChatMessage[]): number {
  return messages.reduce((acc, m) => {
    if (m.role !== 'assistant') {
      return acc;
    }
    const parsed = parseAgentAssistantPayload(m.content);
    if (parsed) {
      return acc + parsed.parts.filter((p) => p.type === 'tool').length;
    }
    return acc + (m.content.match(/<tool_call /g)?.length ?? 0);
  }, 0);
}

/** 空快照工厂（每次返回全新引用，避免模块常量被调用方变异） */
const EMPTY_SNAPSHOT: () => IdeChatSnapshot = () => ({
  threads: [],
  messages: {},
  currentId: null,
  currentIdByWin: {},
  plans: {},
  executedPlanKeys: {},
  planApprovals: {},
  memoryState: {},
  agentSessions: {},
  compactState: {},
  compactionReuse: {},
  skillToolState: {},
  subAgentTasks: {},
  pendingInteractions: {},
  pendingQueues: {},
  pausedQueueThreads: {},
  codeCliAcpBindings: {},
  codeCliAcpUsage: {},
  dshSessionEvents: {},
  dshSessionEventIssues: {},
});

/** 默认新建线程标题（渲染层「新会话」语义一致） */
const DEFAULT_THREAD_TITLE = '新会话';

/** 线程标题自动命名截取长度（与 threadTitleCore THREAD_TITLE_MAX_CHARS=30 统一口径） */
const AUTO_TITLE_MAX_CHARS = 30;

/** IDE 内置 agent 会话存储（线程/消息持久化，独立窗口共享） */
const chatStore = new Store<Record<string, unknown>>({
  name: 'ide-yuna-chat',
});

// info 防抖落盘窗口（毫秒，值为 100）
const CHAT_SNAPSHOT_PERSIST_DEBOUNCE_MS = 100;

// info 主快照落盘消息持久化开关（false=完全剥离；消息权威在每线程 JSONL）
const CHAT_SNAPSHOT_PERSIST_MESSAGES = false;

// info 条数截窗上限（PERSIST_MESSAGES=true 时的每线程保留窗口）
const CHAT_SNAPSHOT_PERSISTED_TAIL = 200;

/** 快照原子镜像文件名（userData/yuna-sessions 下，供崩溃恢复） */
const CHAT_SNAPSHOT_MIRROR_FILE = 'ide-chat-snapshot.json';

/**
 * 解析快照原子镜像文件路径（app 未就绪返回 null，回退旧存储路径）。
 * @returns 镜像文件绝对路径或 null
 */
function chatSnapshotMirrorFile(): string | null {
  try {
    return path.join(app.getPath('userData'), 'yuna-sessions', CHAT_SNAPSHOT_MIRROR_FILE);
  } catch {
    return null;
  }
}

/** 旧路径落盘（electron-store 键写入；异常仅留痕不中断） */
function persistChatSnapshotLegacy(snapshot: IdeChatSnapshot): void {
  try {
    chatStore.set(StoreStorageKey.IdeYunaChatStore, snapshot);
  } catch (err) {
    // info 落盘失败仅留痕不中断：内存权威仍可用，下次写入重试
    aiLogger.error(`[ideChat] snapshot persist failed: ${err}`);
  }
}

/** 防抖落盘器：窗口内高频 writeSnapshot 合并为最后一次原子落盘（旧路径可经环境开关回退） */
const chatSnapshotPersist = createSessionSnapshotPersist<IdeChatSnapshot>({
  mode: resolveSessionSnapshotPersistMode(),
  resolveFile: chatSnapshotMirrorFile,
  debounceMs: CHAT_SNAPSHOT_PERSIST_DEBOUNCE_MS,
  legacyPersist: persistChatSnapshotLegacy,
  // info 落盘投影：消息表按线程截断为尾部窗口——
  // info 29MB 级快照的全量 stringify/写盘是主进程周期性阻塞与切换卡顿的主因；
  // info 完整历史权威在 JSONL（hydrate 按视图合并，快照窗口消息按 id 去重不重复），
  // info 尾部窗口为无会话文件的线程兜底与 hydrate 前窗口提供近期消息；内存权威不受影响
  serialize: (snapshot) => {
    // info 完全剥离分支：主快照只剩元数据（KB 级），落盘成本与消息量脱钩
    if (!CHAT_SNAPSHOT_PERSIST_MESSAGES) {
      const { messages: _messages, ...rest } = snapshot;
      return rest;
    }
    const messages: Record<string, IdeChatMessage[]> = {};
    for (const [threadId, list] of Object.entries(snapshot.messages)) {
      messages[threadId] =
        list.length > CHAT_SNAPSHOT_PERSISTED_TAIL ? list.slice(-CHAT_SNAPSHOT_PERSISTED_TAIL) : list;
    }
    return { ...snapshot, messages };
  },
  onError: (error) => {
    aiLogger.error(`[ideChat] snapshot atomic persist failed: ${String(error)}`);
  },
});

/** 内存权威快照（惰性首载；readSnapshot/writeSnapshot 均走此缓存，防抖窗口内读-改-写不丢更新） */
let snapshotCache: IdeChatSnapshot | null = null;

/**
 * 仅标记快照待防抖落盘（不触发消息镜像与关键同步落盘）。
 * 供 usage 累加、文件触碰等附属字段使用，避免与 session 消息写路径耦合。
 * @param snapshot 当前权威快照
 */
function persistSnapshotFieldsSoon(snapshot: IdeChatSnapshot): void {
  snapshotCache = snapshot;
  chatSnapshotPersist.push(snapshot);
}

/** 压缩复用快照回写通道（读-改-写合并补丁；空态删除键防残留） */
function emitCompactionReusePatch(threadId: string, patch: CompactionReusePatch): void {
  const next = readSnapshot();
  const merged = applyCompactionReusePatch(next.compactionReuse[threadId], patch);
  if (merged.preserve || merged.abort) {
    next.compactionReuse[threadId] = merged;
  } else {
    delete next.compactionReuse[threadId];
  }
  writeSnapshot(next);
}

/** 构造压缩复用快照运行时接线（恢复数据取当前快照；回写经合并补丁通道） */
function buildCompactionReuseRuntime(threadId: string): CompactionReuseRuntime {
  return {
    restore: readSnapshot().compactionReuse[threadId],
    emit: (patch) => emitCompactionReusePatch(threadId, patch),
  };
}

/** 规范化 compactState 快照映射（逐线程条目校验；超限载荷丢弃留痕，空态键不保留） */
function normalizeCompactStateMap(raw: unknown): IdeChatSnapshot['compactState'] {
  const result: IdeChatSnapshot['compactState'] = {};
  if (typeof raw !== 'object' || raw === null) {
    return result;
  }
  for (const [threadId, entry] of Object.entries(raw as Record<string, unknown>)) {
    const normalized = normalizeCompactStatePersistEntry(entry);
    if (normalized.snapcompactDropped) {
      aiLogger.warn(`[ideChat] snapcompact 归档快照超限丢弃: thread=${threadId}`);
    }
    if (normalized.entry) {
      result[threadId] = normalized.entry;
    }
  }
  return result;
}

/** 规范化待补偿丢弃标记（重载期脏数据不阻断会话加载） */
function normalizePendingTurnDiscards(raw: unknown): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return result;
  }
  for (const [threadId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(value)) {
      continue;
    }
    const ids = value.filter((id): id is string => typeof id === 'string' && id.length > 0);
    if (ids.length > 0) {
      result[threadId] = ids;
    }
  }
  return result;
}

/**
 * 规范化计划批准记录映射（读盘容错：非法项丢弃，空记录不保留键）。
 * @param raw 原始快照字段
 * @returns 归一后的线程批准记录映射
 */
function normalizePlanApprovalMap(raw: unknown): Record<string, PlanApprovalRecord[]> {
  const result: Record<string, PlanApprovalRecord[]> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return result;
  }
  for (const [threadId, value] of Object.entries(raw as Record<string, unknown>)) {
    const records = normalizePlanApprovalRecords(value);
    if (records.length > 0) {
      result[threadId] = records;
    }
  }
  return result;
}

/**
 * 读取线程计划批准记录（缺失为空数组）。
 * @param threadId 线程 id
 * @returns 批准记录（时间正序）
 */
function readPlanApprovalRecords(threadId: string): PlanApprovalRecord[] {
  const records = readSnapshot().planApprovals[threadId] ?? [];
  // info 同步跨模块桥：装配点据此决定是否注入已批准计划参考段
  setApprovedPlanReference(threadId, resolveApprovedPlanReference(records));
  return records;
}

/**
 * 追加一条计划批准/模式记录（去重由纯核保证；无变化不落盘）。
 * @param threadId 线程 id
 * @param record 待追加记录
 */
function appendPlanApproval(threadId: string, record: PlanApprovalRecord): void {
  const snapshot = readSnapshot();
  const current = snapshot.planApprovals[threadId] ?? [];
  const next = appendPlanApprovalRecord(current, record);
  if (next === current) {
    return;
  }
  snapshot.planApprovals[threadId] = next;
  writeSnapshot(snapshot);
  // info 追加后同步桥（批准/暂停/进入计划模式即时反映到装配点）
  setApprovedPlanReference(threadId, resolveApprovedPlanReference(next));
}

/**
 * 记录计划模式转换：进入 plan 追加边界；plan → 非 plan 追加暂停边界。
 * 批准记录由显式批准入口写入，本函数不承担批准语义。
 * @param threadId 线程 id
 * @param mode 本轮会话模式
 */
function recordPlanModeTransition(threadId: string, mode: string): void {
  const records = readPlanApprovalRecords(threadId);
  if (mode === 'plan') {
    appendPlanApproval(threadId, { mode: 'plan' });
    return;
  }
  const last = records[records.length - 1];
  if (last?.mode === 'plan') {
    appendPlanApproval(threadId, { mode: 'plan_paused' });
  }
}

/**
 * 执行参考门禁：仅记录过批准路径/标题的载荷允许注入执行参考。
 * @param threadId 线程 id
 * @param planExecute 渲染层执行载荷
 * @returns 放行载荷；未记录批准时 undefined（并留痕）
 */
function gatePlanExecute(
  threadId: string,
  planExecute: IdePlanExecutePayload,
): IdePlanExecutePayload | undefined {
  const reference = resolveApprovedPlanReference(readPlanApprovalRecords(threadId));
  const approved = isPlanApprovedForExecution(reference, {
    path: planExecute.fromAbsPath,
    title: planExecute.planTitle,
  });
  if (!approved) {
    aiLogger.warn(
      `[ide-chat] 未记录批准的计划载荷已阻断执行参考注入: thread=${threadId} ` +
        `path=${planExecute.fromAbsPath ?? '<none>'} title=${planExecute.planTitle ?? '<none>'}`,
    );
    return undefined;
  }
  return planExecute;
}

/** 快照信封形状校验（崩溃恢复只接受完整可解析信封） */
function isChatSnapshotEnvelope(
  value: unknown,
): value is SessionSnapshotEnvelope<Partial<IdeChatSnapshot>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const envelope = value as { savedAt?: unknown; payload?: unknown };
  return (
    typeof envelope.savedAt === 'number' &&
    typeof envelope.payload === 'object' &&
    envelope.payload !== null &&
    !Array.isArray(envelope.payload)
  );
}

/**
 * 读取快照原子镜像（主文件损坏/缺失时从残留临时文件恢复）。
 * @returns 镜像载荷；不可用时 undefined（回退旧 electron-store 路径）
 */
function readChatSnapshotMirror(): Partial<IdeChatSnapshot> | undefined {
  if (resolveSessionSnapshotPersistMode() !== 'atomic') {
    return undefined;
  }
  const file = chatSnapshotMirrorFile();
  if (!file) {
    return undefined;
  }
  const recovered = readJsonFileWithRecovery<SessionSnapshotEnvelope<Partial<IdeChatSnapshot>>>(
    file,
    isChatSnapshotEnvelope,
  );
  if (!recovered) {
    return undefined;
  }
  if (recovered.recoveredFromTemp) {
    aiLogger.warn('[ideChat] 快照主文件不可用，已从临时文件恢复最近一次完整写入');
  }
  return recovered.value.payload;
}

/** 从磁盘加载快照（缺省字段兜底，防历史脏数据缺键） */
function loadSnapshotFromStore(): IdeChatSnapshot {
  // info 原子镜像优先（新路径）；缺失/损坏时回退旧 electron-store 键
  const raw =
    readChatSnapshotMirror() ??
    (chatStore.get(StoreStorageKey.IdeYunaChatStore) as
      | Partial<IdeChatSnapshot>
      | undefined);
  const dshSessionFields = normalizeDshSessionSnapshotFields(
    raw?.dshSessionEvents,
    raw?.dshSessionEventIssues,
  );
  for (const [threadId, issue] of Object.entries(dshSessionFields.issues)) {
    aiLogger.warn(`[dsh-session] 线程 ${threadId} 的事件日志损坏并已隔离: ${issue.error}`);
  }
  const snapshot: IdeChatSnapshot = {
    threads: Array.isArray(raw?.threads) ? raw.threads : EMPTY_SNAPSHOT().threads,
    messages: normalizeMessageMap(raw?.messages),
    currentId: raw?.currentId ?? null,
    currentIdByWin: raw?.currentIdByWin ?? EMPTY_SNAPSHOT().currentIdByWin,
    plans: raw?.plans ?? EMPTY_SNAPSHOT().plans,
    executedPlanKeys: raw?.executedPlanKeys ?? EMPTY_SNAPSHOT().executedPlanKeys,
    planApprovals: normalizePlanApprovalMap(raw?.planApprovals),
    memoryState: raw?.memoryState ?? EMPTY_SNAPSHOT().memoryState,
    agentSessions: raw?.agentSessions ?? EMPTY_SNAPSHOT().agentSessions,
    compactState: normalizeCompactStateMap(raw?.compactState),
    compactionReuse: normalizeCompactionReuseStateMap(raw?.compactionReuse),
    skillToolState:
      raw?.skillToolState && typeof raw.skillToolState === 'object'
        ? raw.skillToolState
        : EMPTY_SNAPSHOT().skillToolState,
    subAgentTasks:
      raw?.subAgentTasks && typeof raw.subAgentTasks === 'object'
        ? raw.subAgentTasks
        : EMPTY_SNAPSHOT().subAgentTasks,
    pendingInteractions: normalizePendingInteractionsMap(raw?.pendingInteractions),
    pendingQueues: normalizeQueueMap(raw?.pendingQueues),
    pausedQueueThreads: normalizePausedMap(raw?.pausedQueueThreads),
    // info 压缩节省账目回读（分隔线徽标数据源；缺失时为空对象，防历史脏数据缺键）
    compactionSavings:
      raw?.compactionSavings && typeof raw.compactionSavings === 'object'
        ? (raw.compactionSavings as Record<string, CompactionSavingsJournal>)
        : {},
    codeCliAcpBindings:
      raw?.codeCliAcpBindings && typeof raw.codeCliAcpBindings === 'object'
        ? (raw.codeCliAcpBindings as Record<string, CodeCliAcpBinding>)
        : EMPTY_SNAPSHOT().codeCliAcpBindings,
    codeCliAcpUsage:
      raw?.codeCliAcpUsage && typeof raw.codeCliAcpUsage === 'object'
        ? (raw.codeCliAcpUsage as Record<string, AcpUsageSnapshot>)
        : EMPTY_SNAPSHOT().codeCliAcpUsage,
    // info 待补偿丢弃轮标记：重载后据此过滤未折叠空轮，避免被丢弃轮复活
    pendingTurnDiscards: normalizePendingTurnDiscards(raw?.pendingTurnDiscards),
    // info xd 挂载 notice 历史回读（resume 重播种源；缺失时为空对象，防重启后重复公告破前缀缓存）
    xdevMountNotices:
      raw?.xdevMountNotices && typeof raw.xdevMountNotices === 'object'
        ? (raw.xdevMountNotices as Record<string, string[]>)
        : {},
    dshSessionEvents: dshSessionFields.events,
    dshSessionEventIssues: dshSessionFields.issues,
  };
  // info 启动对账：孤儿线程键删除 + 无活 waiter 的门标记恢复态（SP-1 重启恢复）
  reconcilePendingInteractions(
    snapshot,
    (threadId) => snapshot.threads.some((t) => t.id === threadId),
    (threadId) =>
      new Set(listPendingInteractionsForThread(threadId).map((item) => item.id)),
  );
  // info 队列重启对账：dispatching/promoted 归位 queued（已落库的丢弃），随后触发空闲排空
  reconcileQueuesOnLoad(snapshot);
  scheduleBootQueueDrain();
  // info 存量迁移：无 workspaceRoot 归属的旧线程回填当前工作区根（线程按工作区
  // scope 归属），避免升级后旧会话在每个项目下重复出现；迁移仅在字段缺失时执行一次
  if (snapshot.threads.some((t) => t.workspaceRoot === undefined)) {
    const migrateRoot = readIdeWorkspaceRoot();
    for (const t of snapshot.threads) {
      if (t.workspaceRoot === undefined) {
        t.workspaceRoot = migrateRoot;
      }
    }
    writeSnapshot(snapshot);
  }
  // info 存量迁移：裸路径归属 → folder 身份键（身份语义升级；
  // folder:<normRootKey(路径)> 与旧路径归一比较等价，查询侧 workspaceRootsEqual 已双向兼容，
  // 此处显式回填仅为统一存储形态，避免双形态长期并存）
  if (
    snapshot.threads.some(
      (t) =>
        typeof t.workspaceRoot === 'string' &&
        t.workspaceRoot !== '' &&
        !t.workspaceRoot.startsWith('folder:') &&
        !t.workspaceRoot.startsWith('untitled:') &&
        !t.workspaceRoot.startsWith('file:'),
    )
  ) {
    for (const t of snapshot.threads) {
      if (
        typeof t.workspaceRoot === 'string' &&
        t.workspaceRoot !== '' &&
        !t.workspaceRoot.startsWith('folder:') &&
        !t.workspaceRoot.startsWith('untitled:') &&
        !t.workspaceRoot.startsWith('file:')
      ) {
        t.workspaceRoot = `folder:${path.resolve(t.workspaceRoot).replace(/\\/g, '/').toLowerCase()}`;
      }
    }
    writeSnapshot(snapshot);
  }
  // info 首次启动迁移：把既有快照消息回填为磁盘 JSONL（幂等，后台执行不阻塞加载）
  migrateThreadsToJsonl(snapshot);
  return snapshot;
}

/** 会话 JSONL 存储根（userData/yuna-sessions；app 未就绪返回 null 静默跳过） */
function sessionStoreRoot(): string | null {
  try {
    return path.join(app.getPath('userData'), 'yuna-sessions');
  } catch {
    return null;
  }
}

/**
 * 把线程会话文件迁移到目标工作区键（桌宠线程自愈迁移用）
 * @param threadId 线程 id
 * @param fromWorkspaceKey 原工作区键（null 视为 untitled）
 * @param toWorkspaceKey 目标工作区键
 * @returns 是否成功移动（源文件不存在返回 false）
 */
export async function relocateThreadSessionFile(
  threadId: string,
  fromWorkspaceKey: string | null,
  toWorkspaceKey: string,
): Promise<boolean> {
  const root = sessionStoreRoot();
  if (!root || !threadId || !toWorkspaceKey || fromWorkspaceKey === toWorkspaceKey) {
    return false;
  }
  const from = sessionFilePath({
    root,
    workspaceKey: fromWorkspaceKey ?? 'untitled',
    threadId,
  });
  const to = sessionFilePath({ root, workspaceKey: toWorkspaceKey, threadId });
  try {
    const source = await fs.stat(from).catch(() => null);
    if (!source) {
      return false;
    }
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.rename(from, to);
    return true;
  } catch {
    return false;
  }
}

/** 首次启动把各线程快照消息回填为磁盘 JSONL（幂等；失败仅留痕，读路径仍回退快照） */
function migrateThreadsToJsonl(snapshot: IdeChatSnapshot): void {
  const root = sessionStoreRoot();
  if (!root) {
    return;
  }
  for (const thread of snapshot.threads) {
    const messages = snapshot.messages[thread.id];
    if (!messages || messages.length === 0) {
      continue;
    }
    void migrateSnapshotToJsonl({
      root,
      threadId: thread.id,
      meta: {
        workspaceKey: thread.workspaceRoot ?? 'untitled',
        title: thread.title,
        createdAt: thread.createdAt,
      },
      messages,
    }).catch(() => {
      // info 迁移失败仅留痕：不中断启动，读路径仍可回退内存快照
    });
  }
}

/** per-thread JSONL 写入串行链（防并发追加 parentId 竞争；失败吞掉不阻塞业务） */
const jsonlWriteChains = new Map<string, Promise<void>>();

/** per-thread 在途写入计数（会话 GC 的活跃判据） */
const pendingJsonlWrites = new Map<string, number>();

/** 记录一次写入开始 */
function markJsonlWriteStart(threadId: string): void {
  pendingJsonlWrites.set(threadId, (pendingJsonlWrites.get(threadId) ?? 0) + 1);
}

/** 记录一次写入结束 */
function markJsonlWriteEnd(threadId: string): void {
  const next = (pendingJsonlWrites.get(threadId) ?? 1) - 1;
  if (next <= 0) {
    pendingJsonlWrites.delete(threadId);
    return;
  }
  pendingJsonlWrites.set(threadId, next);
}

/** 线程 JSONL 写入取消代次（删除会话时递增，旧队列任务落空） */
const jsonlWriteEpochs = new Map<string, number>();

/**
 * 取消线程排队中的 JSONL 写入（会话删除专用）
 * 递增代次并断开串行链；旧任务执行前发现代次变化即跳过，避免删除后重建空文件
 * @param threadId 线程 id
 */
function cancelJsonlWrites(threadId: string): void {
  jsonlWriteEpochs.set(threadId, (jsonlWriteEpochs.get(threadId) ?? 0) + 1);
  jsonlWriteChains.delete(threadId);
  pendingJsonlWrites.delete(threadId);
}

/** 串行化线程 JSONL 写入任务 */
function enqueueJsonlWrite(threadId: string, task: () => Promise<unknown>): Promise<void> {
  markJsonlWriteStart(threadId);
  const epoch = jsonlWriteEpochs.get(threadId) ?? 0;
  const prev = jsonlWriteChains.get(threadId) ?? Promise.resolve();
  const next = prev
    .then(() => {
      // info 会话已删除：跳过删除前排队的写入，防止空文件/旧消息复活
      if ((jsonlWriteEpochs.get(threadId) ?? 0) !== epoch) {
        return undefined;
      }
      return task();
    })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => markJsonlWriteEnd(threadId));
  jsonlWriteChains.set(threadId, next);
  return next;
}

/** 已执行过 TTL 清理的工作区根（避免每次访问重复遍历） */
const ttlCleanedRoots = new Set<string>();

/**
 * 调度工作区运行期产物 TTL 清理（每工作区仅执行一次）：
 * 工具产物（tool-results）保留 7 天、临时目录（.yuna/tmp）保留 3 天，记忆目录豁免。
 */
function scheduleWorkspaceTtlCleanup(root: string): void {
  if (ttlCleanedRoots.has(root)) {
    return;
  }
  ttlCleanedRoots.add(root);
  setImmediate(() => {
    void (async () => {
      try {
        const candidates: Array<{ path: string; mtimeMs: number }> = [];
        const collect = async (dir: string, rel: string): Promise<void> => {
          let entries: Dirent[];
          try {
            entries = await fs.readdir(dir, { withFileTypes: true });
          } catch {
            return;
          }
          for (const entry of entries) {
            const full = path.join(dir, entry.name);
            const relPath = `${rel}/${entry.name}`;
            if (entry.isDirectory()) {
              await collect(full, relPath);
              continue;
            }
            try {
              const stat = await fs.stat(full);
              candidates.push({ path: relPath, mtimeMs: stat.mtimeMs });
            } catch {
              /* 统计失败跳过该文件 */
            }
          }
        };
        await collect(path.join(root, '.yuna', 'local', 'tool-results'), '.yuna/local/tool-results');
        await collect(path.join(root, '.yuna', 'tmp'), '.yuna/tmp');
        const victims = selectTtlVictims(candidates, Date.now());
        for (const victim of victims) {
          const full = path.join(root, ...victim.split('/'));
          try {
            await fs.rm(full, { force: true });
          } catch {
            /* 删除失败留待下次清理 */
          }
        }
        if (victims.length > 0) {
          aiLogger.info(`[ideChat] 运行期产物 TTL 清理: root=${root}, removed=${victims.length}`);
        }
        // info 会话文件维护：体积与年龄双超阈值才清理，存在在途写入的线程一律保留
        const maintenance = await runSessionMaintenance({
          root,
          isActive: (threadId) => (pendingJsonlWrites.get(threadId) ?? 0) > 0,
          // info 重启对账只恢复未投递结果：其他会话只读保留，不自动重跑
          resumePendingOnly: true,
          pendingResultThreadIds: () => asyncJobJournal.pendingDeliveryThreadIds(),
        });
        if (maintenance.removed.length > 0) {
          aiLogger.info(`[ideChat] 会话文件 GC: root=${root}, removed=${maintenance.removed.length}`);
          // info 被 GC 的会话不再提供引用：立即回收其独占 blob
          scheduleSessionBlobCleanup(root, { force: true });
        }
        if (maintenance.resume.pendingResults.length > 0) {
          aiLogger.info(
            `[ideChat] 待补投递会话: root=${root}, pending=${maintenance.resume.pendingResults.length}`,
          );
        }
        // info 回放数据剥离与 GC 共用触发入口；设置缺省关闭，启用后缺省干跑
        if (maintenance.strip && (maintenance.strip.wouldStrip > 0 || maintenance.strip.stripped > 0)) {
          aiLogger.info(
            `[ideChat] 会话回放数据剥离: root=${root}, dryRun=${maintenance.strip.dryRun}, wouldStrip=${maintenance.strip.wouldStrip}, stripped=${maintenance.strip.stripped}, records=${maintenance.strip.records}, bytes=${maintenance.strip.bytes}`,
          );
        }
      } catch (err) {
        aiLogger.warn(
          `[ideChat] 运行期产物 TTL 清理失败: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    })();
  });
}

/** 已执行过临时媒体文档回收的工作区根（避免重复遍历） */
const mediaDocumentCleanedRoots = new Set<string>();

/** 调度工作区临时媒体文档回收（TTL + 容量；失败不影响主流程） */
function scheduleMediaDocumentCleanup(workspaceRoot: string): void {
  if (!workspaceRoot || mediaDocumentCleanedRoots.has(workspaceRoot)) {
    return;
  }
  mediaDocumentCleanedRoots.add(workspaceRoot);
  setImmediate(() => {
    void (async () => {
      try {
        const result = await cleanupWorkspaceTempDocuments(workspaceRoot);
        if (result.removed.length > 0) {
          aiLogger.info(
            `[ideChat] 临时文档清理: root=${workspaceRoot}, removed=${result.removed.length}`,
          );
        }
      } catch {
        /* 临时文档回收失败不影响会话主流程 */
      }
    })();
  });
}

/** 线程 JSONL 存储上下文（root + meta；app/线程缺失返回 null） */
export function sessionStoreContext(
  threadId: string,
): { root: string; meta: SessionThreadMeta } | null {
  const root = sessionStoreRoot();
  if (!root) {
    return null;
  }
  const thread = readSnapshot().threads.find((t) => t.id === threadId);
  if (!thread) {
    return null;
  }
  // info 运行期产物清理（每工作区首次访问时执行一次：工具产物与临时目录按 TTL 淘汰，记忆目录豁免）
  scheduleWorkspaceTtlCleanup(root);
  // info 临时媒体文档回收以工作区根为存储位置，单独按工作区去重
  if (thread.workspaceRoot) {
    scheduleMediaDocumentCleanup(thread.workspaceRoot);
  }
  // info 会话 blob 清理（限频）：回收历史上删除会话/附件遗留的孤儿文件
  scheduleSessionBlobCleanup(root);
  return {
    root,
    meta: { workspaceKey: thread.workspaceRoot ?? 'untitled', title: thread.title, createdAt: thread.createdAt },
  };
}

/**
 * 读取会话 header 的 fork 花费基线（仅透传可选字段，不改动任何统计口径）。
 * 非 fork/旧会话 header 缺省该字段时返回 undefined。
 *
 * @param threadId 线程 id
 * @returns fork 基线（own/subagents/aiuNano）；无会话文件或无基线时为 undefined
 */
async function readThreadForkBaseline(threadId: string): Promise<SessionSpend | undefined> {
  try {
    const ctx = sessionStoreContext(threadId);
    if (!ctx) {
      return undefined;
    }
    const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
    const header = await readSessionHeader(file);
    return header?.forkBaseline;
  } catch {
    // info header 读取失败不影响费用统计主链路：按无基线处理
    return undefined;
  }
}

/**
 * 删除线程的 JSONL 会话文件（线程删除联动；缺失/失败静默）。
 * @param threadId 线程 id
 * @returns 会话文件是否删除成功（失败时调用方不得清理统计）
 */
async function removeThreadSessionFiles(threadId: string): Promise<boolean> {
  // info 线程删除联动：清空日期/工作目录 journal 与空闲维护调度器
  resetDateCwdJournalState(threadId);
  disposeSessionIdleMaintenance(threadId);
  const ctx = sessionStoreContext(threadId);
  // info 无会话文件可删时视为删除成功：仅清理统计，避免残留孤儿行
  if (!ctx) return true;
  const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
  let removed = false;
  try {
    await fs.rm(file, { force: true });
    // info 删除成功后失效 entries 缓存：防后续追加把已删条目当作基线复活
    invalidateSessionEntriesCache(file);
    removed = true;
  } catch {
    removed = false;
  }
  // info 会话文件删除后同步清理视图破坏索引（索引缺失/删除失败不阻塞主流程）
  await removeViewBreakIndex(file);
  // info 会话文件删除完成后立即回收无引用 blob（写保护窗口内的新内容延迟）
  scheduleSessionBlobCleanup(ctx.root, { force: true });
  return removed;
}

/** 统一 append 入口：把线程当前消息镜像到 JSONL（追加缺失、幂等、后台串行） */
function appendSessionEntry(threadId: string): void {
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  // info 下次写入前重试待补偿折叠：先折叠尾部空轮，再追加新消息，避免空轮夹在历史中
  retryPendingTurnDiscards(threadId);
  const messages = readSnapshot().messages[threadId] ?? [];
  void enqueueJsonlWrite(threadId, () =>
    syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages }),
  );
}

/** 落盘一条日期/工作目录 journal 记录（追加式；失败静默不影响轮次） */
function persistDateCwdJournalEntry(threadId: string, entry: DateCwdJournalEntry): void {
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  void enqueueJsonlWrite(threadId, () =>
    appendCustomEntry({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      data: {
        type: DATE_CWD_JOURNAL_CUSTOM_TYPE,
        version: 1,
        at: entry.at,
        date: entry.date,
        cwd: entry.cwd,
        changes: entry.changes,
      },
    }),
  );
}

/**
 * 解析本轮日期/工作目录提醒
 * 仅在日期跨天或工作目录变化时返回提醒；只读进程内 entries 缓存，不阻塞轮次。
 */
function resolveTurnDateCwdReminder(
  threadId: string,
  cwd: string | undefined,
): string | null {
  if (!cwd) {
    return null;
  }
  try {
    const cached = getCachedSessionEntries(threadId);
    const ctx = sessionStoreContext(threadId);
    // info 会话文件已存在但 entries 未加载：基线未知，本轮不记录（防恢复后重放旧日期）
    const sessionExists = ctx
      ? existsSync(
          sessionFilePath({
            root: ctx.root,
            workspaceKey: ctx.meta.workspaceKey,
            threadId,
          }),
        )
      : false;
    const result = resolveThreadDateCwdJournal({
      threadId,
      cwd,
      now: Date.now(),
      ...(cached ? { entries: cached } : {}),
      sessionExists,
    });
    if (result.appended) {
      persistDateCwdJournalEntry(threadId, result.appended);
    }
    return result.reminder;
  } catch {
    // info journal 异常不阻断轮次：本轮不注入日期/工作目录提醒
    return null;
  }
}

/** 预算裁剪落盘：镜像裁剪前原文后追加 budget_trim entry（重启按记录恢复占位） */
function persistBudgetTrimEntry(
  threadId: string,
  prev: readonly IdeChatMessage[],
  changes: ReadonlyArray<{ entryId: string; content: string }>,
): void {
  const ctx = sessionStoreContext(threadId);
  if (!ctx || changes.length === 0) {
    return;
  }
  void enqueueJsonlWrite(threadId, async () => {
    await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages: prev });
    await appendBudgetTrimEntry({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      changes,
    });
  });
}

/** 压缩落盘：先镜像历史，再追加 compaction entry（JSONL 权威全量；失败静默） */
function persistCompactionEntry(input: {
  /** 线程 id */
  threadId: string;
  /** 压缩前完整历史（用于镜像） */
  prev: readonly IdeChatMessage[];
  /** 首个保留下标 */
  retainedFrom: number;
  /** 压缩摘要正文 */
  summaryText: string;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算（进压缩标记，供磁盘重建） */
  tokensAfter?: number;
  /** 死路告警（进压缩标记，快照丢失也可还原） */
  warning?: string;
  /** 压缩来源（进压缩标记） */
  method?: 'summary' | 'fallback';
  /** 压缩线路（进压缩标记） */
  line?: 'native' | 'local-summary';
  /** 原生压缩签名块 */
  signature?: string;
  /** 工具集修订号 */
  toolsRevision?: string;
  /** 压缩产物归属 provider（跨 provider 回放判定维度） */
  provider?: string;
  /** 压缩产物适配器协议（provider 绑定载荷判定维度） */
  apiProtocol?: string;
  /** provider 报告用量 */
  usage?: { inputTokens?: number; outputTokens?: number };
  /** 压缩触发原因（分隔线与节省账目落库用；缺省视为手动命令） */
  trigger?: CompactionDividerTrigger;
  /** 保留尾部消息条数（分隔线徽标展示字段；缺省 0 不展示） */
  keptCount?: number;
}): void {
  const { threadId, prev, retainedFrom, summaryText, tokensBefore } = input;
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  void enqueueJsonlWrite(threadId, async () => {
    // info 落盘序列由 compactionPersistCore 统一（镜像原文 → 解析首个保留 entry → 追加压缩标记）
    await persistCompactionEntryCore(
      {
        syncSnapshot: (messages) => syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages }),
        appendCompaction: (args) =>
          appendCompactionEntry({ root: ctx.root, meta: ctx.meta, threadId, ...args }),
      },
      {
        prev,
        retainedFrom,
        summaryText,
        tokensBefore,
        ...(input.tokensAfter !== undefined ? { tokensAfter: input.tokensAfter } : {}),
        ...(input.warning ? { warning: input.warning } : {}),
        ...(input.method ? { method: input.method } : {}),
        ...(input.line ? { line: input.line } : {}),
        ...(input.signature ? { signature: input.signature } : {}),
        ...(input.toolsRevision ? { toolsRevision: input.toolsRevision } : {}),
        ...(input.provider ? { provider: input.provider } : {}),
        ...(input.apiProtocol ? { apiProtocol: input.apiProtocol } : {}),
        ...(input.usage ? { usage: input.usage } : {}),
      },
    );
  });
}

/**
 * 压缩分隔线与节省账目落库（WS-AC 接线，三臂共用；失败静默不影响压缩主流程）：
 * 快照线程消息追加分隔线消息（重复边界抑制后写入，防紧邻同边界分隔线堆叠），
 * 节省账目按「前-后」口径追加到线程级 journal 持久化（渲染层节省徽标数据源）。
 */
function persistCompactionDividerAndSavings(input: {
  /** 线程 id */
  threadId: string;
  /** 压缩级别 */
  method: 'summary' | 'fallback';
  /** 实际压缩方法（分隔线标注；缺省回落 compacted） */
  dividerMethod?: CompactionDividerMethod;
  /** 压缩触发原因（manual=命令 / auto-post-turn=轮末调度 / overflow=溢出恢复） */
  trigger: CompactionDividerTrigger;
  /** 压缩前 token 估算 */
  tokensBefore: number;
  /** 压缩后 token 估算 */
  tokensAfter: number;
  /** 被压缩消息条数 */
  compressedCount: number;
  /** 保留尾部消息条数 */
  keptCount: number;
  /** 首个保留 entry id（压缩边界标识；可缺省） */
  firstKeptEntryId?: string;
}): void {
  // info 压缩展示开关（AC5 主进程侧消费）：读 agent 域 compactionDisplay{showDivider,showSavings}，
  // info 缺省=展示（与渲染层缺省开一致）；渲染层经 settings:set 随 agent 域落库，主进程每臂即时读取
  const rawDisplay = readAgentSettingsSnapshot().compactionDisplay;
  const display = (
    rawDisplay && typeof rawDisplay === 'object' && !Array.isArray(rawDisplay) ? rawDisplay : {}
  ) as { showDivider?: boolean; showSavings?: boolean };
  const showDivider = display.showDivider !== false;
  const showSavings = display.showSavings !== false;
  const next = readSnapshot();
  const messages = next.messages[input.threadId];
  if (!messages || messages.length === 0) {
    return;
  }
  // info 落库时间戳（分隔线与节省账目同拍同口径）
  const at = Date.now();
  // info 分隔线消息写入（分隔线展示开关关闭时跳过；节省开关关闭时 meta 省略 freedTokens 节省数字段）
  if (showDivider) {
    const dividerInput = {
      level: input.method,
      trigger: input.trigger,
      ...(input.dividerMethod ? { method: input.dividerMethod } : {}),
      tokensBefore: input.tokensBefore,
      tokensAfter: input.tokensAfter,
      compressedCount: input.compressedCount,
      keptCount: input.keptCount,
      at,
      ...(input.firstKeptEntryId ? { firstKeptEntryId: input.firstKeptEntryId } : {}),
    };
    // info 紧邻同边界分隔线替换语义（重复压缩落同一边界时不堆叠）
    const withDivider = suppressDuplicateDividers([
      ...messages,
      buildCompactionDividerMessage(dividerInput, createIdeChatMessageId, { includeSavings: showSavings }),
    ]) as IdeChatMessage[];
    next.messages[input.threadId] = withDivider;
  }
  // info 线程级节省账目追加（快照域持久化，随防抖落盘；与分隔线展示解耦，开关关闭照记；多轮累计供节省徽标）
  const journal = applyCompactionSavings(
    next.compactionSavings?.[input.threadId] as CompactionSavingsJournal | undefined,
    {
      level: input.method,
      trigger: input.trigger,
      tokensBefore: input.tokensBefore,
      tokensAfter: input.tokensAfter,
      at,
    },
  );
  if (!next.compactionSavings) {
    next.compactionSavings = {};
  }
  next.compactionSavings[input.threadId] = journal;
  writeSnapshot(next);
}

/** 编辑重发分叉落盘：先镜像历史，再追加分叉 entry + 新用户消息 entry（失败静默） */
function persistBranchEntry(
  threadId: string,
  prev: readonly IdeChatMessage[],
  visibleIndex: number,
  newMessage: IdeChatMessage,
): void {
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  void enqueueJsonlWrite(threadId, async () => {
    await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages: prev });
    const fromEntryId = visibleIndex > 0 ? prev[visibleIndex - 1]?.id ?? null : null;
    const branch = await appendBranchEntry({ root: ctx.root, meta: ctx.meta, threadId, fromEntryId, summary: '' });
    if (!branch.ok) {
      return;
    }
    await appendMessageEntry({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      parentId: branch.id,
      message: newMessage as SessionStoreMessage,
    });
  });
}

/**
 * 轮末模型提及授权逐条落库（AH 接线）：把服务层新增授权追加为会话 JSONL 的
 * model_mention entry（parentId 链到当前分支 leaf），条目不进消息投影、随分支回放授权。
 * 会话文件缺失或写入冲突静默跳过，不影响轮次。
 */
async function persistModelMentionEntries(
  threadId: string,
  added: ReadonlyArray<{ selector: string; agent: string; name: string }>,
): Promise<void> {
  if (added.length === 0) {
    return;
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
  // info 会话文件缺失（轮末尚未落盘过）静默跳过：补 header 交由常规落盘路径
  if (!existsSync(file)) {
    return;
  }
  // info 形状守卫：伪名/选择器/展示名非法的条目剔除（写出读端必丢，不如不写）
  const valid = added.filter(
    (item) =>
      typeof item?.agent === 'string' &&
      MODEL_MENTION_AGENT_RE.test(item.agent) &&
      typeof item?.selector === 'string' &&
      item.selector.trim().length > 0 &&
      typeof item?.name === 'string' &&
      item.name.trim().length > 0,
  );
  if (valid.length === 0) {
    return;
  }
  // info 并发追加冲突时重读后重试：后台消息镜像可能领先本轮 stat，直接失败会永久丢授权
  // info 首轮 leaf 固定为授权归属父节点，重试只校准文件快照，避免父节点漂移到并发写入之后
  let leafParentId: string | null | undefined;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const entries = await readSessionEntries(file);
    const stat = await fs.stat(file);
    if (leafParentId === undefined) {
      leafParentId = inferLeaf(entries) ?? null;
    }
    // info 批内链式成链：首条挂当前分支 leaf，后续依次成链（同批授权保持相邻）
    let parentId: string | null = leafParentId;
    const stamp = Date.now();
    const newEntries: ModelMentionEntry[] = valid.map((item, index) => {
      const entry: ModelMentionEntry = {
        id: `mm-${randomUUID().slice(0, 8)}`,
        parentId,
        timestamp: stamp + index,
        kind: 'model_mention',
        agent: item.agent,
        selector: item.selector.trim(),
        name: item.name.trim(),
      };
      parentId = entry.id;
      return entry;
    });
    const result = await appendEntriesGuarded({
      file,
      entries: newEntries,
      expected: { version: entries.length, sizeBytes: stat.size, updatedAt: stat.mtimeMs },
    });
    if (result.conflict) {
      continue;
    }
    if (result.ok) {
      cacheThreadSessionEntries(threadId, await readSessionEntries(file));
    }
    return;
  }
}

/** 消息表形状归一化（脏数据防御）：非数组脏数据条目剔除防下游 TypeError */
function normalizeMessageMap(
  raw: unknown,
): Record<string, IdeChatMessage[]> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Record<string, IdeChatMessage[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(value)) {
      out[key] = value as IdeChatMessage[];
    }
  }
  return out;
}

/** 队列项形状归一化（脏数据防御）：缺 id 或正文与 parts 皆空的条目剔除；信封字段随行读回 */
function normalizeQueueItem(raw: unknown): FeatureEnvelopeQueueItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id : '';
  const text = typeof rec.text === 'string' ? rec.text : '';
  const parts =
    Array.isArray(rec.parts) && rec.parts.length > 0 ? rec.parts : undefined;
  // info 正文与 parts 皆空无派发意义，剔除防幽灵条目
  if (!id || (!text && !parts)) {
    return null;
  }
  const status =
    rec.status === 'dispatching' || rec.status === 'promoted'
      ? rec.status
      : 'queued';
  const knowledgeBaseIds = parseKnowledgeBaseIds(rec.knowledgeBaseIds);
  const knowledgeItemIds = parseKnowledgeItemIds(rec.knowledgeItemIds);
  const webSearch = parseWebSearch(rec.webSearch);
  return {
    id,
    createdAt: typeof rec.createdAt === 'number' ? rec.createdAt : 0,
    status,
    text,
    ...(parts ? { parts } : {}),
    ...(typeof rec.mode === 'string' ? { mode: rec.mode } : {}),
    ...(typeof rec.modelId === 'string' ? { modelId: rec.modelId } : {}),
    ...(rec.planExecute !== undefined ? { planExecute: rec.planExecute } : {}),
    ...(knowledgeBaseIds ? { knowledgeBaseIds } : {}),
    ...(knowledgeItemIds ? { knowledgeItemIds } : {}),
    ...(webSearch !== undefined ? { webSearch } : {}),
    ...(typeof rec.dshRequestId === 'string' && rec.dshRequestId.trim()
      ? { dshRequestId: rec.dshRequestId.trim() }
      : {}),
    // info 信封字段持久化读回（重启后出队仍可派发到原特性域）
    ...readFeatureEnvelopeFields(rec),
  };
}

/** 队列表形状归一化（脏数据防御）：非数组键剔除、空队列不保留键 */
function normalizeQueueMap(
  raw: unknown,
): Record<string, IdeChatQueueItem[]> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Record<string, IdeChatQueueItem[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(value)) {
      continue;
    }
    const items: FeatureEnvelopeQueueItem[] = [];
    for (const entry of value) {
      const item = normalizeQueueItem(entry);
      if (item) {
        items.push(item);
      }
    }
    if (items.length > 0) {
      out[key] = items;
    }
  }
  return out;
}

/** 暂停标记表形状归一化（脏数据防御）：仅保留 true 条目 */
function normalizePausedMap(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const out: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === true) {
      out[key] = true;
    }
  }
  return out;
}

/** 判定线程最近一条用户消息是否与队列项等值（重启对账防重复派发） */
function hasEqualTailUserMessage(
  messages: IdeChatMessage[] | undefined,
  item: IdeChatQueueItem,
): boolean {
  const list = messages ?? [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const message = list[i];
    if (!message || message.role !== 'user') {
      continue;
    }
    return (
      message.content === item.text &&
      JSON.stringify(message.parts ?? null) === JSON.stringify(item.parts ?? null)
    );
  }
  return false;
}

/** 队列重启对账：已删线程残留丢弃、盾位归位 queued、尾部已落库条目丢弃（空队列删键） */
function reconcileQueuesOnLoad(snapshot: IdeChatSnapshot): void {
  const liveThreadIds = new Set(snapshot.threads.map((t) => t.id));
  for (const [threadId, queue] of Object.entries(snapshot.pendingQueues)) {
    // info 已删线程的残留队列直接丢弃（防启动后对幽灵线程派发、防存储泄漏）
    if (!liveThreadIds.has(threadId)) {
      delete snapshot.pendingQueues[threadId];
      continue;
    }
    const reconciled = reconcileOnLoad(queue, (item) =>
      hasEqualTailUserMessage(snapshot.messages[threadId], item),
    );
    if (reconciled.length > 0) {
      snapshot.pendingQueues[threadId] = reconciled;
    } else {
      delete snapshot.pendingQueues[threadId];
    }
  }
  // info 同步清掉已删线程的暂停标记
  if (snapshot.pausedQueueThreads) {
    for (const threadId of Object.keys(snapshot.pausedQueueThreads)) {
      if (!liveThreadIds.has(threadId)) {
        delete snapshot.pausedQueueThreads[threadId];
      }
    }
  }
}

/** 读取快照（内存权威：返回缓存引用，调用方读-改-写回写不丢更新） */
export function readSnapshot(): IdeChatSnapshot {
  if (!snapshotCache) {
    snapshotCache = loadSnapshotFromStore();
    // info 首载后异步 JSONL 权威读取（保守超集覆盖；不阻塞同步读）
    void startSessionHydration();
  }
  return snapshotCache;
}

/**
 * 等待会话首次装载与中断轮恢复完成。
 *
 * 历史读取入口必须先等待，否则重启后可能先返回仅含用户消息的快照，
 * 让已恢复的 failed/partial 记录在 UI 与 RPC 中暂时消失。
 */
export async function ensureSessionHydrated(): Promise<void> {
  readSnapshot();
  await startSessionHydration();
}

/** 写入快照（更新内存权威 + 防抖异步落盘镜像） */
export function writeSnapshot(snapshot: IdeChatSnapshot): void {
  // info 保留治理：超保留数的最老线程降级为归档引用（原文写入归档文件，可回读）
  applyThreadRetention(snapshot);
  snapshotCache = snapshot;
  chatSnapshotPersist.push(snapshot);
  // info JSONL choke point：快照落盘时仅镜像已变更线程的消息到 JSONL（增量）。
  // info 消息变更不再同步冲刷整份快照：JSONL 已是消息权威，崩溃后由 hydrate 重建视图；
  // info 整份快照交由防抖原子落盘，避免每次追加触发全量序列化写盘。
  mirrorChangedThreadsToJsonl(snapshot);
}

// DSH 会话事件与 IDE 线程快照共用同一份同步权威，插件门面和真实模型结算均在此提交。
configureDshSessionEventHost({
  read: (threadId) => {
    const snapshot = readSnapshot();
    return readDshSessionLog({
      events: snapshot.dshSessionEvents ?? {},
      issues: snapshot.dshSessionEventIssues ?? {},
    }, threadId);
  },
  append: (threadId, draft) => {
    const snapshot = readSnapshot();
    const fields = {
      events: snapshot.dshSessionEvents ?? {},
      issues: snapshot.dshSessionEventIssues ?? {},
    };
    const appended = appendDshSessionSnapshotEvent(fields, threadId, draft);
    snapshot.dshSessionEvents = appended.fields.events;
    snapshot.dshSessionEventIssues = appended.fields.issues;
    writeSnapshot(snapshot);
    broadcastToYunaWindows('ide-chat:event', {
      type: 'dsh_session_event',
      threadId,
      event: appended.event,
    });
    return appended.event;
  },
  appendAssistantSettlement: (threadId, attemptId, draft) => {
    if (attemptId.length === 0 || attemptId.trim() !== attemptId
      || (draft.type !== 'assistant/attempt' && draft.type !== 'assistant/message')) {
      throw new Error('dsh-session-assistant-settlement-invalid');
    }
    const snapshot = readSnapshot();
    const fields = {
      events: snapshot.dshSessionEvents ?? {},
      issues: snapshot.dshSessionEventIssues ?? {},
    };
    const appended = appendDshSessionSnapshotEvent(fields, threadId, draft);
    snapshot.dshSessionEvents = appended.fields.events;
    snapshot.dshSessionEventIssues = appended.fields.issues;
    writeSnapshot(snapshot);
    broadcastToYunaWindows('ide-chat:event', {
      type: 'dsh_session_assistant_settlement',
      threadId,
      attemptId,
      entry: { type: 'event', event: appended.event },
    });
    return appended.event;
  },
  publishLiveChunk: (threadId, event) => {
    const validated = parseDshAssistantLiveChunkEvent(event);
    broadcastToYunaWindows('ide-chat:event', {
      type: 'dsh_session_assistant_live_chunk',
      threadId,
      event: validated,
    });
  },
});

/** 保留治理执行间隔（毫秒）：限流降级判定开销 */
const RETENTION_CHECK_INTERVAL_MS = 60_000;

/** 上次保留治理判定时刻 */
let lastRetentionCheckAt = 0;

/** 估算线程消息体量（字节；中英混排按 2 字节/字符近似） */
function estimateThreadBytes(messages: readonly IdeChatMessage[]): number {
  let bytes = 0;
  for (const message of messages) {
    bytes += (typeof message.content === 'string' ? message.content.length : 0) * 2;
  }
  return bytes;
}

/**
 * 线程保留治理（压缩而非丢弃语义）：
 * 超出保留数的最老线程不被删除，而是把消息正文降级为归档引用（骨架与条数保留），
 * 完整原文写入 `.yuna/archives/<threadId>.json`，可随时回读（同时充当改写前备份）。
 */
function applyThreadRetention(snapshot: IdeChatSnapshot): void {
  const now = Date.now();
  if (now - lastRetentionCheckAt < RETENTION_CHECK_INTERVAL_MS) {
    return;
  }
  lastRetentionCheckAt = now;
  const workspaceRoot = readIdeWorkspaceRoot();
  if (!workspaceRoot || snapshot.threads.length === 0) {
    return;
  }
  const views = snapshot.threads.map((thread) => ({
    id: thread.id,
    updatedAt: thread.updatedAt,
    bytes: estimateThreadBytes(snapshot.messages[thread.id] ?? []),
  }));
  for (const threadId of selectThreadsToDowngrade(views)) {
    const messages = snapshot.messages[threadId];
    if (!messages || messages.length === 0) {
      continue;
    }
    const threadBytes = estimateThreadBytes(messages);
    const plan = planThreadDowngrade(
      threadId,
      messages.map((message) => ({
        id: message.id,
        role: message.role,
        contentLength: typeof message.content === 'string' ? message.content.length : 0,
      })),
      threadBytes,
    );
    if (!plan.downgrade) {
      continue;
    }
    const archived = writeThreadArchive(workspaceRoot, threadId, messages);
    if (!archived) {
      continue;
    }
    const downgradeSet = new Set(plan.downgradeIndexes);
    snapshot.messages[threadId] = messages.map((message, index) =>
      downgradeSet.has(index)
        ? { ...message, content: `[历史内容已归档: ${archived.relPath}]` }
        : message,
    );
    aiLogger.info(
      `[ideChat] 线程保留降级: threadId=${threadId}, downgraded=${plan.downgradeIndexes.length}/${messages.length}, archive=${archived.relPath}`,
    );
  }
}

/** 线程消息镜像签名缓存（长度 + 末条 id）：长度/末条变化即视为变更 */
let lastMirroredSignatures = new Map<string, string>();

/** 镜像已变更线程到 JSONL，返回是否存在线程消息变更（供关键消息同步落盘判定） */
function mirrorChangedThreadsToJsonl(snapshot: IdeChatSnapshot): boolean {
  const diff = diffThreadMessageChanges(snapshot.messages, lastMirroredSignatures);
  lastMirroredSignatures = diff.nextSignatures;
  // info 逐线程追加 JSONL 条目（签名去重）；删除线程仅清缓存，文件删除由线程删除路径处理
  for (const threadId of diff.changedThreadIds) {
    appendSessionEntry(threadId);
  }
  return diff.changedThreadIds.length > 0;
}

/** JSONL 读取权威标记（首载后异步触发一次） */
let sessionHydrated = false;

/** 本次进程的首次会话装载任务（并发读取复用同一 Promise） */
let sessionHydrationPromise: Promise<void> | null = null;

/**
 * 启动一次会话装载；已启动时返回同一任务，完成后保持已完成状态。
 *
 * @returns 可等待的装载任务
 */
function startSessionHydration(): Promise<void> {
  if (sessionHydrated) {
    return sessionHydrationPromise ?? Promise.resolve();
  }
  sessionHydrated = true;
  sessionHydrationPromise = hydrateSnapshotFromJsonl()
    .catch((err) => {
      aiLogger.warn(
        `[ide-chat] JSONL 会话装载失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    })
    .finally(() => {
      sessionHydrationPromise = null;
    });
  return sessionHydrationPromise;
}

/** 已恢复检查点幂等键（并发/二次恢复不重复插入记录） */
const restoredInterruptedTurnKeys = new Set<string>();

/** 启动期已恢复中断轮的线程：禁止启动队列排空把同一轮重跑 */
const interruptedBootThreads = new Set<string>();

/**
 * JSONL 读取权威：首载后异步用磁盘 JSONL 的**当前视图**与快照消息合并。
 * 视图全量采纳；快照独有消息按归档判据分流（已折叠归档的不复活、JSONL 滞后的追加），
 * 空视图保留快照——结构性分歧覆盖 + 绝不丢消息。
 */
/**
 * 给尾部停在用户消息的线程补中断失败占位（幂等）。
 *
 * @param snapshot 当前快照
 * @param threadId 线程 id
 * @returns 是否新增了占位
 */
function appendUnfinishedTailToThread(
  snapshot: IdeChatSnapshot,
  threadId: string,
): boolean {
  const messages = snapshot.messages[threadId];
  if (!threadId || !messages || isIdeChatRunning(threadId)) {
    return false;
  }
  const last = messages[messages.length - 1];
  // info 旧进程在退出前落了一条空助手占位：没有可读输出即视为中断失败轮
  if (
    last?.role === 'assistant' &&
    !last.status &&
    (last.content == null || String(last.content).trim().length === 0)
  ) {
    last.status = 'failed';
    last.content = '（中断轮未产出可读文本）\n\n[本轮因应用退出中断，已恢复部分产出]';
    return true;
  }
  const tail = buildUnfinishedTailMessage(messages);
  if (!tail) {
    return false;
  }
  messages.push({
    id: createIdeChatMessageId('assistant'),
    ...tail,
  } as IdeChatMessage);
  // info 中断轮已由失败占位收尾，清掉旧队列，禁止启动排空把同一轮再跑一次
  interruptedBootThreads.add(threadId);
  delete snapshot.pendingQueues[threadId];
  delete snapshot.pausedQueueThreads?.[threadId];
  return true;
}

async function hydrateSnapshotFromJsonl(): Promise<void> {
  const snapshot = snapshotCache;
  if (!snapshot) return;
  let changed = false;
  for (const thread of snapshot.threads) {
    const ctx = sessionStoreContext(thread.id);
    if (!ctx) continue;
    try {
      const loaded = await loadSession({
        root: ctx.root,
        meta: ctx.meta,
        threadId: thread.id,
        snapshotMessages: (snapshot.messages[thread.id] ?? []) as readonly SessionStoreMessage[],
      });
      if (loaded.source !== 'jsonl') continue;
      const view = deriveCurrentView(loaded.entries);
      // info 待补偿丢弃轮：JSONL 尚未折叠时从加载视图剔除，重载不复活被丢弃空轮
      const pendingDiscardIds = new Set(readPendingTurnDiscards(thread.id));
      const jsonlMessages = view.items
        .filter((item) => !pendingDiscardIds.has(item.entryId))
        .map((item) => item.message) as unknown as IdeChatMessage[];
      // info 加载期重试补偿折叠（尾部已可折叠时落盘并清标记）
      retryPendingTurnDiscards(thread.id);
      const current = snapshot.messages[thread.id] ?? [];
      // info entries 已读入即入缓存（含压缩前原文）：供全量视图渲染与历史搜索复用
      cacheThreadSessionEntries(thread.id, loaded.entries);
      // info hydrate 合并：JSONL 视图全量采纳，快照独有消息按归档判据分流——
      // info 已折叠归档的不复活（采纳视图），JSONL 滞后的追加到尾部（不丢快照消息）；
      // info 快照独有压缩投影卡一律丢弃：凭证存在时视图自带卡（去重防双卡），
      // info 凭证缺失（压缩中断）即回滚折叠（压缩未提交不生效）；超集成立吸收为纯采纳
      const archivedIds = collectArchivedMessageIds(loaded.entries);
      const merged = mergeHydratedThreadMessages(current, jsonlMessages, archivedIds, {
        isCompactionCard: isIdeCompactionCard,
      });
      if (merged.changed && (merged.snapshotOnlyCount > 0 || merged.rolledBackCount > 0)) {
        aiLogger.warn(
          `[ide-chat] JSONL hydrate 分歧合并: threadId=${thread.id}, snapshotOnly=${merged.snapshotOnlyCount}, archived=${merged.archivedCount}, appended=${merged.appendedCount}, rolledBack=${merged.rolledBackCount}`,
        );
      }
      snapshot.messages[thread.id] = merged.messages;
      lastMirroredSignatures.set(thread.id, computeThreadMessageSignature(merged.messages));
      if (merged.changed) {
        changed = true;
      }
    } catch {
      // info 单线程 JSONL 读取失败不影响其余
    }
  }
  // info 中断轮恢复：把未完成轮的 partial 追加为 failed 消息（不丢已产出内容）
  try {
    const checkpoints = await readTurnCheckpoints();
    for (const checkpoint of checkpoints) {
      interruptedBootThreads.add(checkpoint.threadId);
      if (isIdeChatRunning(checkpoint.threadId)) {
        continue;
      }
      let messages = snapshot.messages[checkpoint.threadId];
      if (!messages) {
        // info 启动恢复早于 JSONL/线程元数据装载时，快照消息可能尚未存在；
        // info 先建空列表落 failed 占位，后续 hydrate 再合并用户消息，避免首 step 前中断恢复记录丢失
        messages = [];
        snapshot.messages[checkpoint.threadId] = messages;
      }
      // info 续跑子代理：从持久化快照收集仍活跃且命中最后一批父调用的子代理
      const continuingSubagents = collectContinuingSubagents(
        snapshot.subAgentTasks as unknown as Record<string, readonly SubAgentTask[]>,
        checkpoint.threadId,
      );
      // info 恢复计划：动作固定先恢复记录、再声明子代理；重复检查点不重复插入
      const plan = buildInterruptedTurnRestorePlan({
        checkpoint,
        messages,
        restoredKeys: restoredInterruptedTurnKeys,
        ...(Object.keys(continuingSubagents).length > 0 ? { continuingSubagents } : {}),
      });
      // info 展开恢复产出：失败记录 + 隐藏子代理通知 + 隐藏重放抑制通知（同内容幂等去重）
      for (const emission of buildInterruptedTurnRestoreEmissions(plan)) {
        // info 隐藏通知按内容去重，重复恢复不重复注入；失败记录由计划幂等保证唯一
        if (
          emission.kind !== 'record' &&
          messages.some((message) => message.content === emission.content)
        ) {
          continue;
        }
        messages.push({
          id: createIdeChatMessageId(emission.role),
          role: emission.role,
          content: emission.content,
          ...(emission.status ? { status: emission.status } : {}),
          ...(emission.display === false ? { display: false } : {}),
        } as IdeChatMessage);
        changed = true;
      }
      if (plan.record) {
        restoredInterruptedTurnKeys.add(plan.key);
      }
      if (plan.record || plan.duplicate) {
        // info 中断轮已有失败落点，清掉旧队列，禁止启动排空重复执行
        delete snapshot.pendingQueues[checkpoint.threadId];
        delete snapshot.pausedQueueThreads?.[checkpoint.threadId];
      }
      await clearTurnCheckpoint(checkpoint.threadId);
    }
  } catch {
    // info 检查点恢复失败不阻断启动
  }
  // info 最终兜底：检查点缺失时，尾部停在用户消息同样视为中断轮，补失败占位
  for (const threadId of Object.keys(snapshot.messages)) {
    if (appendUnfinishedTailToThread(snapshot, threadId)) {
      changed = true;
    }
  }
  if (changed) {
    chatSnapshotPersist.push(snapshot);
  }
}

/**
 * 回退线程到指定消息（追加 branch entry + 重挂同批工具结果，快照重写为该分支视图）
 *
 * @param threadId 线程 id
 * @param targetMessageId 目标消息 entry id
 * @returns 回退结果
 */
async function rewindThreadToMessage(
  threadId: string,
  targetMessageId: string,
  options?: { summary?: string },
): Promise<RewindResult> {
  if (isThreadBusyIncludingAcp(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return { ok: false, error: 'thread-not-found' };
  }
  const file = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId,
  });
  const entries = await readSessionEntries(file);
  const plan = planRewind({ entries, targetEntryId: targetMessageId });
  if (!plan.ok || !plan.anchorEntryId) {
    return { ok: false, error: plan.error ?? 'rewind-failed' };
  }
  const snapshot = readSnapshot();
  const current = (snapshot.messages[threadId] ?? []) as readonly SessionStoreMessage[];
  // info 先镜像当前快照，保证 JSONL 含完整历史后再追加分支
  await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages: current });
  // info 回退前 leaf：镜像后的完整历史末条（撤销回退时以它为分支父节点恢复全量视图）
  const fullEntries = await readSessionEntries(file);
  const leafEntryId = inferLeaf(fullEntries);
  // info #33 切分支摘要：被离开分支经分支树核心收集 + LLM 摘要（含读取/修改文件清单），
  // info 失败/中止回退既有静态摘要文案（回退主流程不因摘要失败中断）
  let branchSummaryText = options?.summary?.trim() || '';
  if (!branchSummaryText) {
    const collected = collectEntriesForBranchSummary(
      fullEntries,
      leafEntryId ?? null,
      plan.anchorEntryId,
    );
    if (collected.entries.length > 0) {
      const summaryResult = await generateBranchSummary(collected.entries, {
        summarize: generateBranchSummaryText,
      });
      if (summaryResult.summary && !summaryResult.aborted && !summaryResult.error) {
        branchSummaryText = summaryResult.summary;
      }
    }
  }
  const branch = await appendBranchEntry({
    root: ctx.root,
    meta: ctx.meta,
    threadId,
    fromEntryId: plan.anchorEntryId,
    // info LLM 摘要优先（含文件清单尾段）；空缺回退既有静态摘要文案
    summary: branchSummaryText || buildRewindSummary(plan),
  });
  if (!branch.ok) {
    return { ok: false, error: 'branch-failed' };
  }
  // info sibling 重挂：同批已完成工具结果副本链式追加到分支点之后，
  // 分支切换后已完成工作仍在活动分支上（模型上下文配对完整，不依赖回放层合成兜底）
  await appendRewindRemounts({
    root: ctx.root,
    meta: ctx.meta,
    threadId,
    parentId: branch.id,
    entries: plan.reattachedEntries ?? [],
  });
  const reloaded = await readSessionEntries(file);
  const view = deriveCurrentView(reloaded);
  const next = readSnapshot();
  next.messages[threadId] = view.messages as unknown as IdeChatMessage[];
  writeSnapshot(next);
  // info 任一回退成功后清理活动检查点，避免后续 rewind 命中过期锚点
  clearCheckpoint(threadId);
  return {
    ok: true,
    ...(plan.report ? { report: plan.report } : {}),
    ...(leafEntryId ? { leafEntryId } : {}),
    ...(plan.droppedCount !== undefined ? { droppedCount: plan.droppedCount } : {}),
  };
}

/**
 * 恢复回退前的 leaf：以原 leaf entry 为父节点追加分支，撤销一次回退。
 *
 * @param threadId 线程 id
 * @param leafEntryId 回退前分支 leaf entry id
 * @returns 恢复结果
 */
async function restoreThreadLeaf(threadId: string, leafEntryId: string): Promise<RewindResult> {
  if (isThreadBusyIncludingAcp(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return { ok: false, error: 'thread-not-found' };
  }
  const file = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId,
  });
  const entries = await readSessionEntries(file);
  if (!entries.some((entry) => entry.id === leafEntryId)) {
    return { ok: false, error: 'leaf-not-found' };
  }
  const snapshot = readSnapshot();
  const current = (snapshot.messages[threadId] ?? []) as readonly SessionStoreMessage[];
  await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages: current });
  const branch = await appendBranchEntry({
    root: ctx.root,
    meta: ctx.meta,
    threadId,
    fromEntryId: leafEntryId,
    // info 摘要留空：撤销只恢复视图，不在会话流中追加分支卡片
    summary: '',
  });
  if (!branch.ok) {
    return { ok: false, error: 'branch-failed' };
  }
  const reloaded = await readSessionEntries(file);
  const view = deriveCurrentView(reloaded);
  const next = readSnapshot();
  next.messages[threadId] = view.messages as unknown as IdeChatMessage[];
  writeSnapshot(next);
  return { ok: true };
}

/**
 * 从 fork 复制链中剔除语音讨论 Brief 卡片条目（子条目重挂到最近非卡片祖先），
 * 保证卡片只在原会话展示，不随分叉/回退新建会话扩散。
 * @param entries 来源会话条目全集
 * @returns 过滤后的条目
 */
function stripVoiceBriefEntries(entries: readonly SessionEntry[]): SessionEntry[] {
  const removedParents = new Map<string, string | null>();
  for (const entry of entries) {
    const meta = (entry as { meta?: { voiceBrief?: unknown } }).meta;
    if (meta?.voiceBrief !== undefined) {
      removedParents.set(entry.id, entry.parentId ?? null);
    }
  }
  if (removedParents.size === 0) {
    return [...entries];
  }
  /** 解析父链到第一个未被剔除的祖先 */
  const resolveParent = (parentId: string | null): string | null => {
    let cursor = parentId;
    const guard = new Set<string>();
    while (cursor && removedParents.has(cursor) && !guard.has(cursor)) {
      guard.add(cursor);
      cursor = removedParents.get(cursor) ?? null;
    }
    return cursor;
  };
  return entries
    .filter((entry) => !removedParents.has(entry.id))
    .map((entry) => {
      const nextParent = resolveParent(entry.parentId ?? null);
      return nextParent === (entry.parentId ?? null) ? entry : { ...entry, parentId: nextParent };
    }) as SessionEntry[];
}

/**
 * 从指定消息分叉为新会话：新会话 id 不复用来源会话，保留 root → 锚点 entry 链
 * （父指针与锚点原样保留），并在 header/线程记录来源元数据；写失败回退且不破坏来源会话。
 *
 * @param threadId 源线程 id
 * @param targetMessageId 分叉点消息 entry id
 * @returns 新线程 id 与标题
 */
async function forkThreadFromMessage(
  threadId: string,
  targetMessageId: string,
): Promise<{ ok: boolean; error?: string; id?: string; title?: string }> {
  if (isThreadBusyIncludingAcp(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return { ok: false, error: 'thread-not-found' };
  }
  const snapshot = readSnapshot();
  const source = snapshot.threads.find((thread) => thread.id === threadId);
  if (!source) {
    return { ok: false, error: 'thread-not-found' };
  }
  const file = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId,
  });
  // info 先把快照中尚未落盘的消息补齐到来源会话（只追加不截断），保证锚点可在 entry 链中定位
  try {
    await syncSnapshotToJsonl({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      messages: (snapshot.messages[threadId] ?? []) as readonly SessionStoreMessage[],
    });
  } catch (error) {
    aiLogger.warn(
      `[ide-chat] fork 前来源会话同步失败: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const entries = await readSessionEntries(file);
  // fork 基线：父会话累计花费作为旧花费，子会话本次从零计算
  const forkUsageSettings = getPetSettingsStore().getSettings();
  const parentUsage = aggregateThreadUsage(
    readIdeUsageEvents(),
    threadId,
    0,
    Date.now() + 1,
    forkUsageSettings.pricing,
    buildPeakContext(forkUsageSettings),
  );
  const forkBaseline =
    parentUsage.total > 0 ? { own: parentUsage.total, subagents: 0 } : undefined;
  const planResult = planForkSession({
    source: { threadId, workspaceKey: ctx.meta.workspaceKey, title: source.title },
    entries: stripVoiceBriefEntries(entries),
    targetEntryId: targetMessageId,
    mintSessionId: () => `thread-${Date.now()}-${randomUUID().slice(0, 6)}`,
    now: () => Date.now(),
    ...(forkBaseline ? { forkBaseline } : {}),
  });
  if (!planResult.ok) {
    return { ok: false, error: planResult.error };
  }
  const plan = planResult.plan;
  const newFile = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId: plan.sessionId,
  });
  // info 写失败由核心清理半成品并返回明确错误；此处尚未改动快照，来源会话保持不变
  const written = await createForkSession({ filePath: newFile, plan });
  if (!written.ok) {
    return { ok: false, error: written.error };
  }
  const view = deriveCurrentView(plan.entries);
  const copied = view.messages as unknown as IdeChatMessage[];
  // info fork 记忆保留起点：复制进来的父 transcript 视为已消费，仅从锚点之后继续抽取
  const forkMemoryRetentionStart = deriveForkMemoryRetentionStart({
    forkedFrom: { sessionId: plan.origin.sessionId, entryId: plan.origin.entryId },
    inheritedThroughEntryId: plan.inheritedThroughEntryId,
    messageIds: copied.map((message) => message.id),
  });
  // info 仅在有效边界时初始化基线；无边界（旧 fork 语义）保持既有零基线
  if (forkMemoryRetentionStart > 0) {
    snapshot.memoryState[plan.sessionId] = {
      hasExtracted: true,
      extractedAt: forkMemoryRetentionStart,
      toolCallsSince: countToolCallMarkers(
        copied.slice(0, forkMemoryRetentionStart),
      ),
    };
  }
  const newThread: IdeChatThread = {
    id: plan.sessionId,
    title: plan.title,
    createdAt: plan.createdAt,
    updatedAt: plan.createdAt,
    previewCount: copied.length,
    hasUserMessages: copied.some((message) => message.role === 'user'),
    workspaceRoot: source.workspaceRoot,
    ...(source.dshAgentPreset ? { dshAgentPreset: source.dshAgentPreset } : {}),
    ...(source.originKind ? { originKind: source.originKind } : {}),
    parentSessionId: threadId,
    forkedFromEntryId: plan.anchorEntryId,
    forkedAt: plan.origin.forkedAt,
  };
  snapshot.threads.unshift(newThread);
  snapshot.messages[plan.sessionId] = copied;
  // info 登记快照即触发统一 JSONL 镜像；新会话 entry 已落盘，镜像按 id 去重为幂等空操作
  writeSnapshot(snapshot);
  return { ok: true, id: plan.sessionId, title: newThread.title };
}

/**
 * 检查点回退：反查最近一次 checkpoint 工具调用所在消息，以其为锚点回退并用报告替换探索记录。
 *
 * @param threadId 线程 id
 * @param report 探索结论（落库为分支摘要，回退后保留）
 * @returns 回退结果
 */
async function rewindThreadToCheckpoint(threadId: string, report: string): Promise<RewindResult> {
  const messages = readSnapshot().messages[threadId] ?? [];
  const anchorId = findCheckpointAnchorMessageId(messages);
  if (!anchorId) {
    return { ok: false, error: 'checkpoint-not-found' };
  }
  const result = await rewindThreadToMessage(threadId, anchorId, { summary: report });
  return result;
}

/**
 * 从分隔线数据解析压缩标记 entry id（WS-AC4）：
 * 分隔线 meta.compactionDivider.firstKeptEntryId 匹配链上最后一条压缩标记；缺失或悬空返回 null。
 */
function matchCompactionEntryByDivider(
  divider: CompactionDivider | undefined,
  entries: readonly SessionEntry[],
): string | null {
  if (!divider?.firstKeptEntryId) {
    return null;
  }
  const matched = [...entries]
    .reverse()
    .find((entry) => entry.kind === 'compaction' && entry.firstKeptEntryId === divider.firstKeptEntryId);
  return matched?.id ?? null;
}

/**
 * 定位「从摘要续聊」分隔线对应的压缩标记 entry id（WS-AC4）：
 * 显式 id 优先按 compaction entry id 命中，否则按分隔线消息 id（快照消息流）换算；
 * 缺省取消息流最后一条压缩分隔线消息；均未命中兜底链上最后一条压缩标记。
 */
function resolveResumeDividerEntryId(
  threadId: string,
  entries: readonly SessionEntry[],
  dividerEntryId?: string,
): string | null {
  if (dividerEntryId) {
    // info 显式 id 为压缩标记 entry id：直接命中
    if (entries.some((entry) => entry.kind === 'compaction' && entry.id === dividerEntryId)) {
      return dividerEntryId;
    }
    // info 显式 id 为分隔线消息 id：按边界标识换算压缩标记
    const byId = (readSnapshot().messages[threadId] ?? []).find((message) => message.id === dividerEntryId);
    if (!byId) {
      return null;
    }
    const matched = matchCompactionEntryByDivider(
      (byId.meta as { compactionDivider?: CompactionDivider }).compactionDivider,
      entries,
    );
    if (matched) {
      return matched;
    }
    // info 旧分隔线缺少 firstKeptEntryId：回退到链上最后一条压缩标记，兼容历史数据
    return isCompactionDividerMessage(byId)
      ? ([...entries].reverse().find((entry) => entry.kind === 'compaction')?.id ?? null)
      : null;
  }
  // info 缺省：消息流最后一条分隔线消息换算；无边界的兜底链上最后一条压缩标记
  const messages = readSnapshot().messages[threadId] ?? [];
  const dividerMessage = [...messages].reverse().find((message) => isCompactionDividerMessage(message));
  const matched = matchCompactionEntryByDivider(
    dividerMessage
      ? (dividerMessage.meta as { compactionDivider?: CompactionDivider }).compactionDivider
      : undefined,
    entries,
  );
  if (matched) {
    return matched;
  }
  return [...entries].reverse().find((entry) => entry.kind === 'compaction')?.id ?? null;
}

/**
 * 从摘要续聊（WS-AC4）：定位压缩分隔线 → planResumeFromSummary 重锚压缩边界前 →
 * 追加分支 entry 使压缩掉的原始上下文恢复进当前视图（快照重写为该分支视图）。
 * 与 rewindThreadToMessage 同构：分支追加 + 视图重载，JSONL 全量历史不裁剪；
 * 摘要正文随分支卡保留（plan.report 落 branch_summary 摘要）。
 */
async function resumeThreadFromSummary(
  threadId: string,
  dividerEntryId?: string,
): Promise<RewindResult> {
  if (isIdeChatRunning(threadId) || isTeamSessionRunning(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return { ok: false, error: 'thread-not-found' };
  }
  const file = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId,
  });
  const entries = await readSessionEntries(file);
  const dividerId = resolveResumeDividerEntryId(threadId, entries, dividerEntryId);
  if (!dividerId) {
    return { ok: false, error: 'divider-not-found' };
  }
  const plan = planResumeFromSummary({ entries, dividerEntryId: dividerId });
  if (!plan.ok) {
    return { ok: false, error: plan.error ?? 'resume-failed' };
  }
  const snapshot = readSnapshot();
  const current = (snapshot.messages[threadId] ?? []) as readonly SessionStoreMessage[];
  // info 先镜像当前快照，保证 JSONL 含完整历史后再追加分支
  await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages: current });
  const branch = await appendBranchEntry({
    root: ctx.root,
    meta: ctx.meta,
    threadId,
    // info 锚点 null=从根分叉（首个保留 entry 悬空时跳回会话起点）
    fromEntryId: plan.anchorEntryId ?? null,
    summary: plan.report ?? '',
  });
  if (!branch.ok) {
    return { ok: false, error: 'branch-failed' };
  }
  // info 分支切换后重载权威链并重建当前视图（压缩前的原始上下文恢复可见）
  const reloaded = await readSessionEntries(file);
  const view = deriveCurrentView(reloaded);
  const next = readSnapshot();
  next.messages[threadId] = view.messages as unknown as IdeChatMessage[];
  writeSnapshot(next);
  return { ok: true, ...(plan.report ? { report: plan.report } : {}) };
}

/** 只读会话快照访问器（跨会话索引消费；返回冻结浅拷贝，防调用方改写权威缓存） */
export function readChatSnapshotReadonly(): Readonly<IdeChatSnapshot> {
  return toReadonlySnapshot(readSnapshot());
}

/** 从读取视图剔除待补偿丢弃轮（UI/检索读取路径同样不得复活已丢弃空轮） */
function excludePendingDiscardedMessages<T extends { id?: string }>(
  threadId: string,
  messages: readonly T[],
): readonly T[] {
  const pending = new Set(readPendingTurnDiscards(threadId));
  if (pending.size === 0) {
    return messages;
  }
  return messages.filter(
    (message) => !(typeof message.id === 'string' && pending.has(message.id)),
  );
}

/**
 * 读取线程全量视图消息（UI 消费；压缩区间内联可见，不做折叠）。
 * 三层回退：entries 进程缓存 → 磁盘 JSONL 只读 → 快照折叠视图（无会话文件的兜底线程）。
 */
async function loadThreadTranscriptMessages(
  threadId: string,
  fallback: readonly IdeChatMessage[],
): Promise<readonly IdeChatMessage[]> {
  // info 读前冲刷该线程挂起的 JSONL 写队列：终态事件（done/error）与落库同拍后，
  // info 渲染层会立即回读本函数；不等队列会命中写入前的旧 entries 缓存，
  // info 刚落库的终答/partial 在视图中丢失（需切出会话再切回才恢复）
  await jsonlWriteChains.get(threadId);
  const cached = getCachedSessionEntries(threadId);
  if (cached && cached.length > 0) {
    return excludePendingDiscardedMessages(
      threadId,
      deriveTranscriptView(cached).messages,
    ) as unknown as IdeChatMessage[];
  }
  const ctx = sessionStoreContext(threadId);
  if (ctx) {
    try {
      const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
      const entries = await readSessionEntries(file);
      if (entries.length > 0) {
        cacheThreadSessionEntries(threadId, entries);
        return excludePendingDiscardedMessages(
          threadId,
          deriveTranscriptView(entries).messages,
        ) as unknown as IdeChatMessage[];
      }
    } catch {
      // info 磁盘读取失败：回落快照视图
    }
  }
  return excludePendingDiscardedMessages(threadId, fallback);
}

/**
 * 读取线程会话条目（分支图投影数据源）：内存缓存 → 磁盘 JSONL。
 * @param threadId 线程 id
 * @returns 会话条目；无会话文件时为空数组
 */
async function loadThreadSessionEntries(threadId: string): Promise<readonly SessionEntry[]> {
  // info 读前冲刷该线程挂起的 JSONL 写队列，避免分支图滞后于最新落库
  await jsonlWriteChains.get(threadId);
  const cached = getCachedSessionEntries(threadId);
  if (cached && cached.length > 0) {
    return cached;
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return [];
  }
  try {
    const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
    const entries = await readSessionEntries(file);
    if (entries.length > 0) {
      cacheThreadSessionEntries(threadId, entries);
    }
    return entries;
  } catch {
    return [];
  }
}

/**
 * 读取线程分支图投影（渲染层会话树 / 回退面板数据源）。
 * @param threadId 线程 id
 * @returns 分支图；无会话文件时为空图
 */
async function loadThreadSessionGraph(threadId: string): Promise<SessionGraphPayload> {
  const entries = await loadThreadSessionEntries(threadId);
  return buildSessionGraph(entries);
}

// info 分页缺省条数（调用方只给游标或未给 limit 时的首页大小）
const DEFAULT_SESSION_MESSAGE_PAGE_LIMIT = 50;

// info 快照分页上限（与文件分页口径一致，防异常大 limit 撑爆单页）
const MAX_SNAPSHOT_MESSAGE_PAGE = 500;

// info 线程消息分页入参（threads:messages 的第二个参数）
interface ThreadMessagePageRequest {
  // info 上一页返回的游标（缺省从最早一条开始）
  cursor?: string;
  // info 本页最大条数
  limit?: number;
  // info 取数方向：head=自游标向后（旧行为）；tail=尾部窗口（首屏），向前翻页游标即上一页窗口首条 id
  mode?: 'head' | 'tail';
  // info tail 模式下要求返回全量（rewind/编辑等内部链路显式声明）
  all?: boolean;
}

/**
 * 解析分页入参：非对象或无有效字段时返回 null（保持旧全量返回）。
 * @param value threads:messages 第二个参数
 * @returns 分页入参或 null
 */
function parseThreadMessagePageRequest(value: unknown): ThreadMessagePageRequest | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as { cursor?: unknown; limit?: unknown; mode?: unknown; all?: unknown };
  const hasCursor = typeof candidate.cursor === 'string' && candidate.cursor.length > 0;
  const hasLimit = typeof candidate.limit === 'number' && Number.isFinite(candidate.limit);
  const hasMode = candidate.mode === 'head' || candidate.mode === 'tail';
  const hasAll = candidate.all === true;
  if (!hasCursor && !hasLimit && !hasMode && !hasAll) {
    return null;
  }
  return {
    ...(hasCursor ? { cursor: candidate.cursor as string } : {}),
    ...(hasLimit ? { limit: candidate.limit as number } : {}),
    ...(hasMode ? { mode: candidate.mode as 'head' | 'tail' } : {}),
    ...(hasAll ? { all: true } : {}),
  };
}

/**
 * 快照消息切片分页（无会话文件时的降级路径；游标 id 优先、下标兜底）。
 * @param messages 快照消息序列
 * @param limit 本页条数
 * @param cursor 上一页游标
 * @returns 本页消息与下一页游标
 */
function paginateSnapshotMessages<T extends { id: string }>(
  messages: readonly T[],
  limit: number,
  cursor: string | undefined,
): { messages: T[]; nextCursor: string | null; hasMore: boolean } {
  const size = Math.min(
    MAX_SNAPSHOT_MESSAGE_PAGE,
    Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 1)),
  );
  let start = 0;
  if (cursor) {
    const decoded = decodeSessionMessageCursor(cursor);
    const matched = messages.findIndex((message) => message.id === decoded.id);
    start = matched >= 0 ? matched + 1 : Math.min(decoded.index, messages.length);
  }
  const page = messages.slice(start, start + size);
  const nextIndex = start + page.length;
  const hasMore = nextIndex < messages.length;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeSessionMessageCursor({ id: last.id, index: nextIndex }) : null;
  return { messages: page, nextCursor, hasMore };
}

/**
 * 分页读取线程消息：有会话文件走流式分页，文件缺失降级为快照切片。
 * @param threadId 线程 id
 * @param fallback 快照消息（降级数据源）
 * @param request 分页入参
 * @returns 本页消息与下一页游标
 */
async function loadThreadMessagePage(
  threadId: string,
  fallback: readonly IdeChatMessage[],
  request: ThreadMessagePageRequest,
): Promise<{ messages: readonly IdeChatMessage[]; nextCursor: string | null; hasMore: boolean }> {
  // info 读前冲刷该线程挂起的 JSONL 写队列，避免命中写入前的旧文件
  await jsonlWriteChains.get(threadId);
  const limit = request.limit ?? DEFAULT_SESSION_MESSAGE_PAGE_LIMIT;
  const ctx = sessionStoreContext(threadId);
  if (ctx) {
    const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
    if (existsSync(file)) {
      const page = await loadSessionMessagesPage(file, {
        limit,
        ...(request.cursor ? { cursor: request.cursor } : {}),
      });
      return {
        messages: excludePendingDiscardedMessages(threadId, page.messages) as unknown as IdeChatMessage[],
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      };
    }
  }
  // info 文件缺失/无存储上下文：快照切片降级，保证兜底线程仍可分页读取
  const source = excludePendingDiscardedMessages(threadId, fallback);
  return paginateSnapshotMessages(source, limit, request.cursor);
}

// info history:// 数据源接线（惰性：模块加载期零副作用，防干扰测试 mock 与循环依赖）
let historyProviderWired = false;

// info 待切段线程集合：new_context 受理后，轮末统一切段并清空快照消息
const pendingNewContextThreads = new Set<string>();

/**
 * 轮末结算新上下文段：同步清空内存快照，异步补写旧段消息并追加归档摘要与 reset_boundary。
 * @param threadId 线程 id
 */
function settleNewContextAtTurnEnd(threadId: string): void {
  if (!pendingNewContextThreads.delete(threadId)) {
    return;
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  const messages = readSnapshot().messages[threadId] ?? [];
  if (messages.length === 0) {
    return;
  }
  const summary = buildContextSegmentArchive(messages);
  // info 先同步清空快照，保证续跑/下一轮立即从新段读取；旧段消息在入队任务里补写 JSONL
  const next = readSnapshot();
  next.messages[threadId] = [];
  const target = next.threads.find((thread) => thread.id === threadId);
  if (target) {
    target.updatedAt = Date.now();
    target.previewCount = 0;
  }
  writeSnapshot(next);
  if (!summary) {
    return;
  }
  void enqueueJsonlWrite(threadId, async () => {
    await syncSnapshotToJsonl({ root: ctx.root, meta: ctx.meta, threadId, messages });
    const boundary = await appendNewContextBoundary({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      summary,
    });
    if (!boundary.ok) {
      aiLogger.warn(`[ideChat] 新上下文段边界写入失败: thread=${threadId}`);
    }
  });
}

/** 注册会话笔记宿主：读写笔记与受理新上下文段请求（存储层 RPC 入口一次接入） */
function registerContextNotesStoreHost(): void {
  registerContextNotesHost({
    read: async ({ threadId }) => {
      const ctx = sessionStoreContext(threadId);
      if (!ctx) {
        return { ok: false, error: 'session-unavailable' };
      }
      const file = sessionFilePath({
        root: ctx.root,
        workspaceKey: ctx.meta.workspaceKey,
        threadId,
      });
      const entries = await readSessionEntries(file);
      return { ok: true, view: readContextNotes(entries) };
    },
    write: async ({ threadId, text }) => {
      const ctx = sessionStoreContext(threadId);
      if (!ctx) {
        return { ok: false, error: 'session-unavailable' };
      }
      if (Buffer.byteLength(text, 'utf8') > MAX_CONTEXT_NOTES_BYTES) {
        return { ok: false, error: 'context-notes-too-large' };
      }
      let response = { ok: false, entryId: '', segmentId: '', error: 'write-failed' };
      await enqueueJsonlWrite(threadId, async () => {
        const result = await appendContextNotesEntry({
          root: ctx.root,
          meta: ctx.meta,
          threadId,
          text,
        });
        response = result.ok
          ? { ok: true, entryId: result.id, segmentId: result.segmentId, error: '' }
          : { ok: false, entryId: '', segmentId: '', error: 'write-failed' };
      });
      return response;
    },
    requestNewContext: async ({ threadId }) => {
      if (!sessionStoreContext(threadId)) {
        return { ok: false, error: 'session-unavailable' };
      }
      pendingNewContextThreads.add(threadId);
      return { ok: true };
    },
  });
}

/** 首次进入 RPC 入口时注入 history 提供方（会话快照适配） */
function ensureHistoryProviderWired(): void {
  if (historyProviderWired) return;
  historyProviderWired = true;
  installChatRpcRegistrationSinks();
  installChatRpcSubAgentSinks();
  registerIdeThreadModelOverrideReader((threadId) => readIdeThreadModelOverride(threadId) || undefined);
  ensureIrcWired();
  ensureMemoryWired();
  registerContextNotesStoreHost();
  registerRewindHandler((request) =>
    request.fromCheckpoint
      ? rewindThreadToCheckpoint(request.threadId, request.report ?? '')
      : rewindThreadToMessage(request.threadId, request.targetMessageId),
  );
  // info 轮内回退执行器：中止收敛后执行，先等该线程 JSONL 写链排空（中止轮部分落盘先于分支追加），
  // info 结果经紧凑命令结果通道落库并推 done（渲染层随即回读回退后的视图）
  registerInTurnRewindExecutor(async (request) => {
    await jsonlWriteChains.get(request.threadId);
    const result = request.fromCheckpoint
      ? await rewindThreadToCheckpoint(request.threadId, request.report ?? '')
      : await rewindThreadToMessage(request.threadId, request.targetMessageId);
    appendCompactCommandResult(
      request.yunaWinId,
      request.threadId,
      result.ok ? `已回退：${result.report ?? ''}` : `回退失败：${result.error ?? 'unknown'}`,
    );
    return result;
  });
  setHistoryRecordProvider(
    createHistoryRecordProvider({
      listThreads: () =>
        readSnapshot()
          .threads.map((thread) => ({
            id: thread.id,
            title: thread.title,
            createdAt: thread.createdAt,
            updatedAt: thread.updatedAt,
          }))
          .sort((a, b) => b.updatedAt - a.updatedAt),
      getMessages: (threadId) => {
        const messages = readSnapshot().messages[threadId];
        if (!messages) return undefined;
        return messages.map((message) => ({
          role: message.role,
          content: message.content,
          status: message.status,
        }));
      },
      getCurrentThreadId: () => readSnapshot().currentId ?? undefined,
      getSessionFile: (threadId) => {
        // info 单线程磁盘 JSONL 会话文件路径（磁盘回退/locate 数据源）
        const root = sessionStoreRoot();
        if (!root) return undefined;
        const thread = readSnapshot().threads.find((t) => t.id === threadId);
        if (!thread) return undefined;
        return sessionFilePath({ root, workspaceKey: thread.workspaceRoot ?? 'untitled', threadId });
      },
      // info 富转录 entry：进程 entries 缓存优先，未命中回落该线程会话 JSONL 只读读取
      getTranscriptEntries: async (threadId: string): Promise<readonly SessionEntry[] | undefined> => {
        const cached = getCachedSessionEntries(threadId);
        if (cached && cached.length > 0) {
          return cached;
        }
        const ctx = sessionStoreContext(threadId);
        if (!ctx) {
          return undefined;
        }
        try {
          const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
          const entries = await readSessionEntries(file);
          if (entries.length > 0) {
            // info 回读命中即回填缓存（后续渲染与 JSONL 写路径共用同一缓存）
            cacheThreadSessionEntries(threadId, entries);
            return entries;
          }
        } catch {
          // info 会话文件不可读：回落消息投影
        }
        return undefined;
      },
    }),
  );
}

/** IRC 装配：进程总线投递目标 + agent:// 发送提供方（registry 驱动；一次性接线） */
function ensureIrcWired(): void {
  IrcBus.global().setDeliveryTarget({
    resolve: (agentId) => {
      const ref = AgentRegistryCore.global().get(agentId);
      if (!ref || ref.kind === 'advisor' || ref.status === 'aborted') {
        return { deliverable: false };
      }
      return { deliverable: true, needsRevive: ref.status === 'parked' };
    },
    revive: async (agentId) => AgentRegistryCore.global().revive(agentId),
    deliver: async (agentId, message) => {
      // info 会话侧投递桥：busy 走中断队列、空闲走唤醒；队列记录注入运行中子代理
      const outcome = await getIrcBridge(agentId).deliver({
        id: message.id,
        from: message.from,
        to: message.to,
        body: message.body,
        ts: message.ts,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...(message.wakeRelay !== undefined ? { wakeRelay: message.wakeRelay } : {}),
      });
      flushIrcBridgeQueue(agentId);
      return outcome;
    },
  });
  setIrcSendProvider({
    resolveSenderId: (ctx) => ctx?.session?.threadId ?? 'main',
    canSend: (_senderId, ctx) => {
      // info 每次发信前重新评估 mesh 接入：设置开启或工作区切换后无需重启即可生效
      ensureAgentMeshWired({
        projectDir: readIdeWorkspaceRoot(),
        settings: readIdeSettingsRootSnapshot(),
      });
      // info 鉴权链：设置开关（irc=false 关闭）+ taskDepth 门禁
      return isIrcEnabled(readIdeSettingsRootSnapshot(), ctx?.taskDepth)
        ? { ok: true }
        : { ok: false, error: 'IRC 已禁用（设置 irc=false）。' };
    },
    // info ?progress 进度更新：正文附进度标记并带 progress 标志（收件方据此知道随后还有正式回复）
    send: (from, to, body, options) =>
      IrcBus.global().send({
        from,
        to,
        body: options?.progress ? `${body} (progress; reply follows)` : body,
        ...(options?.progress ? { progress: true } : {}),
        ...(options?.broadcast ? { broadcast: true } : {}),
      }),
    // info 广播授权：仅主代理可 agent://all，子代理/advisor/未登记发送者拒绝
    canBroadcast: (senderId) =>
      resolveIrcBroadcastGate(senderId, (agentId) => AgentRegistryCore.global().get(agentId)),
    broadcastTargets: (senderId) => AgentRegistryCore.global().listVisibleTo(senderId).map((ref) => ref.id),
  });
  // info 跨实例任务消息：accessor 读实时 mesh 名单；关闭时 handler 回退本实例解析
  setCrossInstanceProvider({
    isEnabled: () => isTaskCrossInstanceEnabled(readIdeSettingsRootSnapshot()),
    localPid: () => getAgentMeshPid(),
    listPeers: () => listAgentMeshPeers().map((peer) => toCrossInstancePeerView(peer)),
    getPeer: (pid) => {
      const peer = getAgentMeshPeer(pid);
      return peer ? toCrossInstancePeerView(peer) : undefined;
    },
    readPeerOutput: (pid, agentId) => readAgentMeshPeerOutput(pid, agentId),
  });
  // info 跨实例 mesh：task.crossInstance 缺省开启时接入统一守护进程 room（失败回退单实例总线）
  ensureAgentMeshWired({
    projectDir: readIdeWorkspaceRoot(),
    settings: readIdeSettingsRootSnapshot(),
  });
}

/** per-agent 会话侧投递桥缓存（IRC 队列语义；进程级） */
const ircBridgeByAgent = new Map<string, IrcBridgeCore>();
/** 取（或建）agent 的投递桥 */
function getIrcBridge(agentId: string): IrcBridgeCore {
  let bridge = ircBridgeByAgent.get(agentId);
  if (!bridge) {
    bridge = new IrcBridgeCore({
      isDisposed: () => AgentRegistryCore.global().get(agentId)?.status === 'aborted',
      isStreaming: () => isSubAgentRunning(agentId),
      planModeEnabled: () => false,
      steer: (record) => {
        deliverIrcToSubAgent(agentId, record.body);
      },
      appendMessage: (record) => {
        deliverIrcToSubAgent(agentId, record.body);
      },
      wakeForIrc: (records) => {
        for (const record of records) {
          deliverIrcToSubAgent(agentId, record.body);
        }
      },
      relay: (record) => {
        // info UI relay：agent↔agent 流量以展示用事件转发渲染层（不落库，不区分线程）
        pushIdeChatEvent('', {
          type: 'irc_relay',
          threadId: '',
          from: record.from,
          to: record.to,
          body: record.body,
        });
      },
    });
    ircBridgeByAgent.set(agentId, bridge);
  }
  return bridge;
}

/** 把投递桥待注入队列刷入运行中子代理 */
function flushIrcBridgeQueue(agentId: string): void {
  const bridge = ircBridgeByAgent.get(agentId);
  if (!bridge) {
    return;
  }
  for (const record of bridge.drainPending()) {
    deliverIrcToSubAgent(agentId, record.body);
  }
  void flushIrcDeferredWakes(agentId);
}

/** 空闲态子代理的暂存唤醒回放（非运行时不消费，保持暂存） */
async function flushIrcDeferredWakes(agentId: string): Promise<void> {
  const bridge = ircBridgeByAgent.get(agentId);
  if (!bridge || !isSubAgentRunning(agentId)) {
    return;
  }
  for (const record of bridge.drainDeferredWakes()) {
    deliverIrcToSubAgent(agentId, record.body);
  }
}

/** 记忆寻址装配：memory:// 多后端（backendId + mnemopi id 查找；一次性接线） */
function ensureMemoryWired(): void {
  // info agent 数据目录（app 未就绪时惰性返回空串，寻址降级为空候选）
  const agentDir = (): string => {
    try {
      return path.join(app.getPath('userData'), 'memory');
    } catch {
      return '';
    }
  };
  // info 记忆后端 id（设置域解析；提供方与会话注册表同口径）
  const resolveBackendId = (): string => resolveMemoryBackend(readIdeSettingsRootSnapshot()).id;
  setMemoryUrlProvider({
    backendId: resolveBackendId,
    // info 结构化命中（bank/store/时间戳/来源）：memory://<id> 渲染 YAML 元数据头
    findById: (cwd, id) => findMnemopiHitById(agentDir(), cwd, id),
    listIds: (cwd) => listMnemopiIds(agentDir(), cwd),
  });
  // info SchemeHost.memoryBackend 同域注入：scheme 文档段广告与提供方真实后端一致
  setSchemeHostMemoryBackendReader(resolveBackendId);
  // info memory:// 会话注册表：活跃会话投影（threadId→sessionId、会话 JSONL→sessionFile、
  // info 工作区根→cwd（仅 folder: 身份键可剥前缀还原为归一路径）、后端设置→backendId）
  setMemorySessionRegistry({
    list: () => {
      const root = sessionStoreRoot();
      return readSnapshot().threads.map((thread) => {
        // info workspaceRoot 存储形态：folder:<归一路径> 剥前缀还原 cwd；
        // info untitled:/file: 身份键无文件系统 cwd（精确身份仍可经 sessionId/sessionFile 绑定）
        const stored = thread.workspaceRoot ?? '';
        const cwd = stored.startsWith('folder:') ? stored.slice('folder:'.length) : undefined;
        return {
          sessionId: thread.id,
          ...(root ? { sessionFile: sessionFilePath({ root, workspaceKey: thread.workspaceRoot ?? 'untitled', threadId: thread.id }) } : {}),
          ...(cwd ? { cwd } : {}),
          backendId: resolveBackendId(),
        };
      });
    },
  });
}

/** 读取会话级模型覆盖（供辅助调用继承会话模型；线程不存在或未覆盖返回空串） */
export function readIdeThreadModelOverride(threadId: string): string {
  const thread = readSnapshot().threads.find((t) => t.id === threadId);
  return thread?.modelId?.trim() ?? '';
}

// info 辅助服务策略按「当前会话 provider」判定：把线程模型覆盖读取器注册给解析链

/** 读取线程的 xd 挂载 notice 历史（resume 重播种源；无记录返回空数组） */
export function readXdevMountNotices(threadId: string): string[] {
  return readSnapshot().xdevMountNotices?.[threadId] ?? [];
}

/** 追加线程的 xd 挂载 notice（保留最近 50 条；防历史无限增长） */
export function appendXdevMountNotice(threadId: string, notice: string): void {
  const snapshot = readSnapshot();
  const existing = snapshot.xdevMountNotices?.[threadId] ?? [];
  const next = [...existing, notice].slice(-50);
  snapshot.xdevMountNotices = { ...(snapshot.xdevMountNotices ?? {}), [threadId]: next };
  writeSnapshot(snapshot);
}

/** 读取线程的编码 CLI ACP 绑定（T20 会话锁定；无绑定返回 null） */
export function readIdeAcpBinding(threadId: string): CodeCliAcpBinding | null {
  return readSnapshot().codeCliAcpBindings[threadId] ?? null;
}

/** 写入线程的编码 CLI ACP 绑定（T20：startSession/恢复/配置变更回写；线程已删时忽略） */
export function persistIdeAcpBinding(binding: CodeCliAcpBinding): void {
  const snapshot = readSnapshot();
  if (!snapshot.threads.some((t) => t.id === binding.threadId)) {
    return;
  }
  snapshot.codeCliAcpBindings[binding.threadId] = binding;
  writeSnapshot(snapshot);
}

/** 清除线程的编码 CLI ACP 绑定（T20：closeSession/删除线程联动） */
export function clearIdeAcpBinding(threadId: string): void {
  const snapshot = readSnapshot();
  if (snapshot.codeCliAcpBindings[threadId]) {
    delete snapshot.codeCliAcpBindings[threadId];
    writeSnapshot(snapshot);
  }
}

/** 读取线程的 ACP 会话累计用量快照（重载恢复基线；无记录返回 null） */
export function readIdeAcpUsage(threadId: string): AcpUsageSnapshot | null {
  return readSnapshot().codeCliAcpUsage[threadId] ?? null;
}

/** 写入线程的 ACP 会话累计用量快照（线程已删时忽略） */
export function persistIdeAcpUsage(threadId: string, snapshot: AcpUsageSnapshot): void {
  const snapshotState = readSnapshot();
  if (!snapshotState.threads.some((t) => t.id === threadId)) {
    return;
  }
  snapshotState.codeCliAcpUsage[threadId] = snapshot;
  writeSnapshot(snapshotState);
}

/** 清除线程的 ACP 用量快照（会话删除/线程删除联动） */
export function clearIdeAcpUsage(threadId: string): void {
  const snapshotState = readSnapshot();
  if (snapshotState.codeCliAcpUsage[threadId]) {
    delete snapshotState.codeCliAcpUsage[threadId];
    writeSnapshot(snapshotState);
  }
}

/** ACP 用户消息落库（T20：binding 元数据进消息 meta；更新 thread 时间戳与 hasUserMessages）；返回消息 id（线程不存在 null） */
export function appendIdeAcpUserMessage(threadId: string, text: string, cliId: string): string | null {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return null;
  }
  const id = createIdeChatMessageId('user');
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id,
    role: 'user',
    content: text,
    meta: { codecliAcp: { cliId } },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 统一 append 入口：ACP 用户消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  // info 侧栏刷新推送（用户消息落库后预览/排序联动）
  pushIdeChatEvent('', { type: 'threads' });
  return id;
}

/** 审查建议旁注落库（role=user + meta.advisor；渲染层渲染系统卡，不参与用户轮次语义） */
export function appendAdvisorNotesAside(
  threadId: string,
  notes: ReadonlyArray<{ severity: string; text: string }>,
): string | null {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread || notes.length === 0) {
    return null;
  }
  const id = createIdeChatMessageId('user');
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id,
    role: 'user',
    content: notes.map((note) => `${note.severity}: ${note.text}`).join('\n'),
    meta: {
      advisor: {
        notes: notes.map((note) => ({ severity: note.severity, text: note.text })),
        at: Date.now(),
      },
    },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  writeSnapshot(snapshot);
  appendSessionEntry(threadId);
  return id;
}

/** 判定消息是否为语音讨论 Brief 卡片消息 */
function isIdeVoiceBriefMessage(message: IdeChatMessage | undefined): boolean {
  return message?.role === 'user' && message.meta?.voiceBrief != null && message.meta?.voiceBrief !== undefined;
}

/** 语音讨论 Brief 卡片落库（role=user + meta.voiceBrief；仅当前线程持久化展示，不进入模型上下文） */
export function appendVoiceBriefMessage(
  threadId: string,
  brief: DesignBrief,
): { ok: boolean; messageId?: string; error?: string } {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  if (!brief || typeof brief.sessionId !== 'string' || typeof brief.markdown !== 'string') {
    return { ok: false, error: 'invalid-voice-brief' };
  }
  const history = snapshot.messages[threadId] ?? [];
  // info 同一讨论会话幂等：已存在同 sessionId 的卡片消息时直接复用
  const existing = history.find(
    (message) => message.meta?.voiceBrief?.sessionId === brief.sessionId,
  );
  if (existing) {
    return { ok: true, messageId: existing.id };
  }
  const id = createIdeChatMessageId('user');
  history.push({
    id,
    role: 'user',
    content: '',
    meta: { voiceBrief: brief },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  appendSessionEntry(threadId);
  pushIdeChatEvent('', { type: 'threads' });
  return { ok: true, messageId: id };
}

/** 移除语音讨论 Brief 卡片消息（同步删除 JSONL entry，失败不改快照避免重启复活） */
export async function removeVoiceBriefMessage(
  threadId: string,
  messageId: string,
): Promise<{ ok: boolean; error?: string }> {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  const target = history.find((message) => message.id === messageId);
  if (!target || !isIdeVoiceBriefMessage(target)) {
    return { ok: false, error: 'message-not-found' };
  }
  const ctx = sessionStoreContext(threadId);
  if (ctx) {
    let removedOk = true;
    await enqueueJsonlWrite(threadId, async () => {
      try {
        const result = await removeMessageEntry({
          root: ctx.root,
          meta: ctx.meta,
          threadId,
          messageId,
        });
        if (!result.ok) {
          removedOk = false;
        }
      } catch {
        removedOk = false;
      }
    });
    if (!removedOk) {
      return { ok: false, error: 'session-write-failed' };
    }
  }
  // info JSONL 写等待期间其他 RPC 可能已更新内存快照：完成移除后重读最新快照再过滤，避免覆盖并发写入
  const latest = readSnapshot();
  const latestThread = latest.threads.find((t) => t.id === threadId);
  if (!latestThread) {
    return { ok: false, error: 'thread-not-found' };
  }
  latest.messages[threadId] = (latest.messages[threadId] ?? []).filter(
    (message) => message.id !== messageId,
  );
  latestThread.updatedAt = Date.now();
  writeSnapshot(latest);
  pushIdeChatEvent('', { type: 'threads' });
  return { ok: true };
}

// info ACP 换绑交接摘要（T47）：读取线程 transcript，按交接格式指引产出摘要文本（超长由 service 侧滑窗截断）
export function readIdeAcpHandoffSummary(threadId: string): string | null {
  const snapshot = readSnapshot();
  const history = snapshot.messages[threadId] ?? [];
  // info 仅取 user/assistant 文本，拼装对话 transcript
  const lines: string[] = [];
  for (const message of history) {
    const role = message.role === 'user' ? '用户' : message.role === 'assistant' ? '助手' : null;
    const text = typeof message.content === 'string' ? message.content.trim() : '';
    if (role && text) {
      lines.push(`${role}：${text}`);
    }
  }
  if (lines.length === 0) {
    return null;
  }
  return `${SUMMARY_HANDOFF_FORMAT_GUIDE}\n\n${lines.join('\n')}`;
}

/** ACP assistant 回复落库（正文 markdown，与内置 agent 历史同构；空文本跳过；回合终结由 service 调用） */
export function appendIdeAcpAssistantMessage(threadId: string, text: string, cliId: string): string | null {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread || !text.trim()) {
    return null;
  }
  const id = createIdeChatMessageId('assistant');
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id,
    role: 'assistant',
    content: text,
    meta: { codecliAcp: { cliId } },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  writeSnapshot(snapshot);
  // info 统一 append 入口：ACP 助手消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  return id;
}

/**
 * ACP /session delete 后继：清空当前线程内容并保留线程作为懒后继
 * - 删除磁盘 JSONL / 消息 / 计划 / 队列 / 绑定等会话数据
 * - 线程保留但 hasUserMessages=false：侧栏不展示空壳，下一条消息落库时再出现
 * - 幂等：无内容且无绑定时返回 deleted=false
 * @param threadId 线程 id
 */
export async function resetIdeAcpThreadAfterDelete(threadId: string): Promise<{ deleted: boolean }> {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((item) => item.id === threadId);
  if (!thread) {
    return { deleted: false };
  }
  const hadMessages = (snapshot.messages[threadId] ?? []).length > 0 || thread.hasUserMessages;
  const hadBinding = Boolean(snapshot.codeCliAcpBindings[threadId]);
  if (!hadMessages && !hadBinding) {
    return { deleted: false };
  }
  // info 删除旧会话文件（JSONL）；await 保证返回后旧数据已不可见，线程条目保留为懒后继
  // info 丢弃删除前排队的 JSONL 写入，避免删除完成后旧队列重建文件
  cancelJsonlWrites(threadId);
  const ctx = sessionStoreContext(threadId);
  if (ctx) {
    resetDateCwdJournalState(threadId);
    disposeSessionIdleMaintenance(threadId);
    const pathInput = { root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId };
    // info 同时删除基础文件与续写副本：仅删 active 路径会残留压缩前的基础 JSONL
    const activeFile = sessionFilePath(pathInput);
    const baseFile = baseSessionFilePath(pathInput);
    await fs.rm(activeFile, { force: true }).catch(() => undefined);
    if (path.resolve(activeFile) !== path.resolve(baseFile)) {
      await fs.rm(baseFile, { force: true }).catch(() => undefined);
    }
  }
  delete snapshot.messages[threadId];
  delete snapshot.plans[threadId];
  delete snapshot.executedPlanKeys[threadId];
  delete snapshot.planApprovals[threadId];
  clearApprovedPlanReference(threadId);
  delete snapshot.compactState[threadId];
  delete snapshot.compactionReuse[threadId];
  delete snapshot.skillToolState[threadId];
  delete snapshot.agentSessions[threadId];
  delete snapshot.memoryState[threadId];
  delete snapshot.pendingInteractions[threadId];
  delete snapshot.pendingQueues[threadId];
  if (snapshot.pausedQueueThreads) {
    delete snapshot.pausedQueueThreads[threadId];
  }
  delete snapshot.codeCliAcpBindings[threadId];
  delete snapshot.codeCliAcpUsage[threadId];
  delete thread.tokenUsage;
  delete thread.fileStates;
  delete thread.titleSource;
  thread.title = DEFAULT_THREAD_TITLE;
  thread.hasUserMessages = false;
  thread.previewCount = 0;
  thread.updatedAt = Date.now();
  // info 懒后继不落盘：先把镜像签名置为空，writeSnapshot 不会把空消息镜像成 JSONL（有内容时再创建）
  lastMirroredSignatures.set(threadId, computeThreadMessageSignature([]));
  writeSnapshot(snapshot);
  return { deleted: true };
}

/** 应用退出前兜底：立即落盘挂起快照（供 before-quit 调用） */
export function flushIdeChatStore(): void {
  chatSnapshotPersist.flush();
}

/** 门记录写入快照并强制落盘（挂起时追加；线程无列表则建键） */
function addPendingGateRecord(record: PendingGateRecord): void {
  const snapshot = readSnapshot();
  const list = snapshot.pendingInteractions[record.threadId];
  if (list) {
    list.push(record);
  } else {
    snapshot.pendingInteractions[record.threadId] = [record];
  }
  writeSnapshot(snapshot);
  // info 门挂起必须即时落盘（防抖窗口内崩溃会丢续跑数据）
  chatSnapshotPersist.flush();
}

/** 门记录从快照移除并强制落盘（解除/消费时；空列表删键防残留） */
function removePendingGateRecord(threadId: string, id: string): void {
  const snapshot = readSnapshot();
  const list = snapshot.pendingInteractions[threadId];
  if (!list) {
    return;
  }
  const next = list.filter((r) => r.id !== id);
  // info 空列表删键防残留（对账时同样以无键为干净态）
  if (next.length > 0) {
    snapshot.pendingInteractions[threadId] = next;
  } else {
    delete snapshot.pendingInteractions[threadId];
  }
  writeSnapshot(snapshot);
  chatSnapshotPersist.flush();
}

/**
 * 竞态补偿刷新落盘（SP-1）：
 * SDK 先启动工具 execute 再等消费端处理 tool-call，门可能先于 pushTool 挂起导致快照缺工具块；
 * 消费端 pushTool 落定后以最新轮次序列化覆写该线程活门记录（无挂起门/无差异时早退不落盘）
 */
/** 门快照 refresh 落盘节流窗口（毫秒，审查修复 F7/M4.1）：窗口内仅更新内存权威，磁盘短暂滞后 */
const GATE_REFRESH_FLUSH_INTERVAL_MS = 800;
/** 上次 refresh 强制落盘时间戳（0 表示从未刷过，首刷立即落盘） */
let lastGateRefreshFlushAt = 0;

function refreshThreadPendingGateRecords(threadId: string, partialTurn: string): void {
  const snapshot = readSnapshot();
  const list = snapshot.pendingInteractions[threadId];
  if (!list || list.length === 0) {
    return;
  }
  const next = refreshPendingGateRecords(list, partialTurn);
  if (!next) {
    return;
  }
  snapshot.pendingInteractions[threadId] = next;
  writeSnapshot(snapshot);
  // info 落盘节流（审查修复 F7/M4.1）：长轮多工具时避免逐 tool-call 全量写盘放大 IO；
  // 节流窗口内崩溃仅丢失 partialTurn 尾部补齐，续跑按原快照校验降级（不丢门记录）
  const now = Date.now();
  if (shouldFlushGateRefresh(now, lastGateRefreshFlushAt, GATE_REFRESH_FLUSH_INTERVAL_MS)) {
    chatSnapshotPersist.flush();
    lastGateRefreshFlushAt = now;
  }
}

/**
 * 查询线程是否存在挂起的交互门。
 * 无挂起门时调用方可跳过全轮序列化；实现只读内存快照，不触发序列化或写盘。
 */
function hasPendingGateRecord(threadId: string): boolean {
  const list = readSnapshot().pendingInteractions[threadId];
  return Array.isArray(list) && list.length > 0;
}

// info 审批记录落盘宿主（模块初始化一次；审批链事件按线程写入会话 JSONL）
function installChatRpcRegistrationSinks(): void {
  installToolApprovalRecordHost({
    resolveContext: (threadId) => sessionStoreContext(threadId),
    enqueue: (threadId, task) => enqueueJsonlWrite(threadId, task),
    // info 审批增量同步写入用量账本 toolApprovals，供审批数据面跨批次合并读取
    audit: (input) => recordToolApprovalUsageFragment({ at: input.at, record: input.record }),
  });

  // info 门记录持久化 sink 注入（模块初始化一次；ideChatService 门观察者经此写快照并强制落盘，SP-1）
  setPendingGateSink({
    add: addPendingGateRecord,
    remove: removePendingGateRecord,
    refresh: refreshThreadPendingGateRecords,
    hasPending: hasPendingGateRecord,
  });

  // info 中止对账后处理 sink 注入（模块初始化一次）：对账强制清理 runningTurns 后联动收敛
  // info 该线程会话快照条目为 aborted 并推送，防子任务/会话卡片永久「运行中」
  setAbortReconcileSink((summary) => {
    finishAgentSessionEntry(summary.yunaWinId || readThreadWin(summary.threadId), summary.threadId, {
      outcome: 'aborted',
      error: '主对话已中止（对账强制收敛）',
      lastUserText: '',
      lastAssistantText: summary.flattenedText,
    });
    // info 强制收敛后补一次出队：对账路径不会经由 onSettled（轮次悬挂未收尾），
    // 不补排空会让 keep-head 队列的队首永久滞留，须用户手动重发
    scheduleQueueDrain(summary.threadId);
  });

  // info 线程展示窗口解析器注入（模块初始化一次）：发起窗口已关闭时事件按线程现展示窗口回退投递
  setIdeThreadWindowResolver((threadId) => readThreadWin(threadId));

  // info 身份迁移 sink 注册（模块初始化一次；saveUntitled untitled→file 身份切换时由 workspaceRpc 触发，
  // threads 会话归属随身份迁移以保留用户数据；反向注册避免 workspaceRpc→chatRpc 循环依赖）
  registerIdentityMigrationSink((fromIdentity, toIdentity) => {
    const snapshot = readSnapshot();
    let migrated = 0;
    for (const t of snapshot.threads) {
      if (t.workspaceRoot === fromIdentity) {
        t.workspaceRoot = toIdentity;
        migrated += 1;
      }
    }
    if (migrated > 0) {
      writeSnapshot(snapshot);
    }
  });
}


/**
 * 恢复态门续跑分流（SP-1 两段式续跑）：
 * 活 waiter 未命中时按 id 全表查快照恢复态门记录，命中即组装响应并触发续跑（异步不阻塞 RPC 返回）；
 * 未命中维持 not-pending 错误（二次响应幂等 no-op，不重复执行）
 */
function respondRestoredGate(
  kind: PendingGateRecord['kind'],
  id: string,
  payload: Record<string, unknown>,
  missError: string,
): { ok: boolean; error?: string } {
  // info 组装响应先于 remove：非法载荷直接拒绝，记录保留（防先删后败丢门）
  const response = buildGateResumeResponse(kind, payload);
  if (!response) {
    return { ok: false, error: 'invalid-recovery-payload' };
  }
  const snapshot = readSnapshot();
  // info id 全局唯一：纯函数按 id+kind 全表定位恢复态记录（活 waiter 未命中才会走到此路径）
  const hit = findPendingGateRecordById(snapshot, kind, id);
  if (!hit) {
    return { ok: false, error: missError };
  }
  const found = hit.record;
  const foundThreadId = hit.threadId;
  // info 前置冲突检查（审查修复 M3.1）：轮次运行中保留记录直接拒绝，防先删后败丢门
  if (hasRunningIdeTurn(foundThreadId)) {
    return { ok: false, error: 'resume-turn-conflict' };
  }
  // info 前置降级检查（审查修复 M3.4）：灰态门后端拒绝续跑，记录保留供灰态卡展示
  if (found.interruptedReason) {
    return { ok: false, error: 'gate-degraded' };
  }
  // info 幂等 remove 先行：防续跑窗口内二次响应重复执行（冲突窗口由续跑入口 sink.add 重挂补偿）
  removePendingGateRecord(foundThreadId, id);
  void resumeIdeTurnFromGate({
    // info 门挂起时刻的发起窗口 id（缺失时事件推送静默丢弃，不影响续跑落库）
    yunaWinId: found.turnMeta.yunaWinId ?? '',
    threadId: foundThreadId,
    record: found,
    response,
    // info 线程存活判定在续跑入口评估：查删与执行间窗口的线程删除放弃工具副作用
    isKnownThread: (tid) => readSnapshot().threads.some((t) => t.id === tid),
    persistResumedTurn: (structuredContent, _flattenedText) => {
      // info 续跑轮次落库（结构化助手消息追加；不触发自动命名/记忆抽取）
      const next = readSnapshot();
      const target = next.threads.find((t) => t.id === foundThreadId);
      if (!target) {
        return;
      }
      const assistantMessages = next.messages[foundThreadId] ?? [];
      // info 续跑轮次思考落库（回放后的 reasoning 与正常轮同口径提取；旧记录无 reasoning 不写字段）
      const resumedThinking = extractTurnThinking(structuredContent);
      assistantMessages.push({
        id: createIdeChatMessageId('assistant'),
        role: 'assistant',
        content: structuredContent,
        ...(resumedThinking ? { thinking: resumedThinking } : {}),
      });
      next.messages[foundThreadId] = assistantMessages;
      target.updatedAt = Date.now();
      target.previewCount = assistantMessages.length;
      target.hasUserMessages = true;
      writeSnapshot(next);
    },
  }).catch((err) => {
    // info 元失败兜底（复审 N1）：降级路径自身写盘异常逃逸时留痕，防未处理 rejection
    aiLogger.error(`[ideChat] resume gate unhandled: ${err}`);
  });
  return { ok: true };
}

/** 清空会话存储（重置 IDE 数据目录用：中止运行轮/交互门后删除持久化键） */
export function clearIdeChatStore(): void {
  for (const t of readSnapshot().threads) {
    abortIdeChat(t.id);
    abortInteractionWaitersForThread(t.id);
  }
  // info 丢弃挂起写入防清空后复活，再删盘上键并重置内存权威
  chatSnapshotPersist.cancel();
  chatStore.delete(StoreStorageKey.IdeYunaChatStore);
  // info 原子镜像同口径清理：防清空后下次启动从镜像恢复旧数据
  const mirrorFile = chatSnapshotMirrorFile();
  if (mirrorFile) {
    try {
      rmSync(mirrorFile, { force: true });
    } catch {
      // info 镜像删除失败忽略：内存权威已重置
    }
  }
  snapshotCache = EMPTY_SNAPSHOT();
}

/** agent_session_sync 推送防抖（毫秒；同线程连续变化仅推一次） */
const AGENT_SESSION_SYNC_DEBOUNCE_MS = 250;

/** 子 agent live 三字段累积表（内存态不落库；threadId → agentId → live 累积） */
const subAgentLiveStreams = new Map<
  string,
  Record<string, { thinking: string; output: string; assistant: string }>
>();

/** 清空指定线程的子任务 live 累积（线程删除联动） */
function clearSubAgentLiveTexts(threadId: string): void {
  subAgentLiveStreams.delete(threadId);
}

/** transcript 存储根目录（userData/transcripts；app 未就绪返回 null 静默跳过） */
function subAgentTranscriptRoot(): string | null {
  try {
    return app.getPath('userData');
  } catch {
    return null;
  }
}

/** transcript 落盘 appender */
const subAgentTranscriptAppender = createTranscriptAppender(subAgentTranscriptRoot(), (file, chunk) => {
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, chunk, 'utf8');
});

/** 排空子代理转录异步合批缓冲（退出前兜底，防最近片段未落盘） */
export function flushSubAgentTranscripts(): Promise<void> {
  return subAgentTranscriptAppender.flush();
}

/** 注册轨迹 sink 累积与防抖推送（TaskCreate 流式执行时回调；服务模块加载即接线） */
function installChatRpcSubAgentSinks(): void {
  registerSubAgentLiveTextSink((yunaWinId, threadId, agentId, patch) => {
    // info 清段信号：live 三字段同时为空串 = 终态清空该 agent 段
    // info（竞态防护：清段前先同步推送一次清段前的累积内容，再清段补推空态收敛）
    const isClear =
      patch.thinking === '' &&
      patch.output === '' &&
      patch.assistant === '';
    if (isClear) {
      const before = subAgentLiveStreams.get(threadId);
      if (before && agentId in before) {
        pushAgentSessionSync(yunaWinId, threadId);
      }
      // info 子代理任务终态：活跃子任务是齐活阻塞源，其完成此前没有出队触发点（队首会永久滞留），此处补触发
      scheduleQueueDrain(threadId);
    }
    const byAgent = subAgentLiveStreams.get(threadId) ?? {};
    const current = byAgent[agentId] ?? { thinking: '', output: '', assistant: '' };
    const next = {
      thinking: isClear ? '' : current.thinking + (patch.thinking ?? ''),
      output: isClear ? '' : current.output + (patch.output ?? ''),
      assistant: isClear ? '' : current.assistant + (patch.assistant ?? ''),
    };
    subAgentLiveStreams.set(threadId, { ...byAgent, [agentId]: next });
    if (patch.transcript) {
      subAgentTranscriptAppender(threadId, agentId, patch.transcript);
    }
    scheduleAgentSessionSync(yunaWinId, threadId);
  });

  /** 注册完成度进度 sink：探测回填即触发会话快照推送（防抖由 scheduleAgentSessionSync 承担） */
  registerSubAgentProgressSink((yunaWinId, threadId) => {
    scheduleAgentSessionSync(yunaWinId, threadId);
  });

  /**
   * 注册步骤图进度存储：读取当前分支最近进度，写入追加 custom entry（断点续跑数据源）。
   * 会话上下文不可用（线程不存在/测试环境）时读返回 undefined、写静默跳过。
   */
  registerTaskStepsProgressStore({
    read: async (threadId) => {
      const ctx = sessionStoreContext(threadId);
      if (!ctx) {
        return undefined;
      }
      const file = sessionFilePath({
        root: ctx.root,
        workspaceKey: ctx.meta.workspaceKey,
        threadId,
      });
      const entries = await readSessionEntries(file);
      return readTaskStepProgress(buildBranch(entries));
    },
    write: (threadId, progress) => {
      const ctx = sessionStoreContext(threadId);
      if (!ctx) {
        return;
      }
      void enqueueJsonlWrite(threadId, () =>
        appendCustomEntry({
          root: ctx.root,
          meta: ctx.meta,
          threadId,
          data: {
            type: TASK_STEPS_PROGRESS_TYPE,
            version: TASK_STEPS_PROGRESS_VERSION,
            prompts: [...progress.prompts],
            sent: progress.sent,
            sentStepIds: [...progress.sentStepIds],
          },
        }),
      );
    },
  });
}


/**
 * 为会话快照注入子 agent 条目（推送与拉取路径共用；与多 agent 字典语义一致）
 * 每个子任务作为独立 agent 条目（id=ta-N，title=任务名，status/live/messages 各自带）挂进
 * session.agents；宿主条目（id=threadId）保持空态不被注入 —— 渲染层 hasSubAgentContent
 * 据此隐藏宿主、显示真实子任务卡片（归属正确、状态随任务收敛，不再出现「IDE Agent 卡在运行中」）。
 */
function attachSubAgentLiveOutput(
  session: Record<string, unknown>,
): Record<string, unknown> {
  const agents = session.agents as Record<string, Record<string, unknown>> | undefined;
  const hostId = agents && Object.keys(agents)[0];
  if (!hostId) {
    return session;
  }
  const views = listSubAgentSnapshotViews(hostId);
  if (views.length === 0) {
    return session;
  }
  for (const view of views) {
    agents[view.id] = {
      id: view.id,
      parentAgentId: null,
      // info 真实创建工具调用 id（渲染层卡片锚定到创建它的消息；旧数据为空串回落最新轮）
      parentToolCallId: view.parentToolCallId,
      // info 任务名经 subAgentTaskTitle 规整（首行截断+回退），替代宿主条目错误的「IDE Agent」标题
      title: view.title,
      runProfile: 'full',
      background: true,
      // info 状态随任务收敛：running/waiting_input/completed/failed/stopped 直透，不再依附主轮会话条目
      status: view.status,
      // info 只读会话标记透传（渲染层只读徽标数据源；普通任务缺省不写字段）
      ...(view.readOnly === true ? { readOnly: true } : {}),
      // info 输出摘要直透（此前写死空串，快照契约缩水点）
      lastOutputSummary: view.lastOutputSummary,
      lastInputSummary:
        view.messages.find((m) => m.role === 'user')?.content.slice(0, 120) ?? '',
      lastResultSummary: view.lastResultSummary,
      lastAssistantFullContent: view.archivedAssistantContent,
      // info 结构化输出与 schema 回退标记透传（渲染层结果卡片数据源）
      ...(view.structuredResult !== undefined
        ? { structuredResult: view.structuredResult }
        : {}),
      ...(view.schemaMode ? { schemaMode: view.schemaMode } : {}),
      ...(view.schemaFallback === true ? { schemaFallback: true } : {}),
      ...(view.usage ? { usage: view.usage } : {}),
      // info 完成度自评透传（渲染层进度条数据源；仅运行中由 view 携带）
      ...(view.completionPercent !== undefined
        ? { completionPercent: view.completionPercent }
        : {}),
      transcriptPath: getAgentTranscriptPath(subAgentTranscriptRoot(), hostId, view.id),
      startedAt: view.startedAt,
      updatedAt: view.updatedAt,
      closedAt: view.status === 'running' ? null : view.updatedAt,
      contextMode: 'none',
      contextTurns: null,
      childAgentIds: [],
      lastError: view.lastError,
      messages: view.messages.map((m) => ({ ...m })),
      ...(view.liveThinking ? { liveThinking: view.liveThinking } : {}),
      ...(view.liveOutput ? { liveOutput: view.liveOutput } : {}),
      ...(view.liveAssistantContent
        ? { liveAssistantContent: view.liveAssistantContent }
        : {}),
    };
  }
  return session;
}

/** 会话快照变更推送到宿主窗口（载荷形状与渲染层 agent_session_sync 消费契约一致） */
function pushAgentSessionSync(yunaWinId: string, threadId: string): void {
  const snapshot = readSnapshot();
  const entry = snapshot.agentSessions[threadId];
  const session = entry ? buildAgentSessionSnapshot(threadId, entry) : null;
  // info 运行线程或有活跃子任务流时注入子 agent 实时输出：
  // info TaskCreate 后台子任务常存活于主轮 completed 之后（异步收尾），
  // info 此时快照 entry 已 completed，但子任务流式输出仍需实时透传到抽屉，
  // info 因此只要存在未清段的子任务累积文本，一律按 live 注入。
  if (session) {
    attachSubAgentLiveOutput(session);
  }
  // info 子 agent 任务表持久化：推送即状态变化信号，防抖天然限频，失败不阻塞推送
  persistSubAgentTasks(snapshot);
  pushIdeChatEvent(yunaWinId, {
    type: 'agent_session_sync',
    threadId,
    session,
  });
}

/** 子 agent 任务表落盘（electron-store 独立键；失败仅告警） */
function persistSubAgentTasks(snapshot: IdeChatSnapshot): void {
  try {
    snapshot.subAgentTasks = snapshotSubAgentRegistry();
    writeSnapshot(snapshot);
  } catch (err) {
    console.warn(
      '[ide-chat] 子 agent 任务表落盘失败:',
      err instanceof Error ? err.message : err,
    );
  }
}

/** 启动恢复子 agent 任务表（模块加载即执行；running 任务收敛为中断失败） */
function restoreSubAgentTasksOnBoot(): void {
  try {
    const stored = readSnapshot().subAgentTasks;
    if (stored && Object.keys(stored).length > 0) {
      restoreSubAgentRegistry(stored);
      console.log(
        '[ide-chat] 子 agent 任务表已恢复: threads=' + Object.keys(stored).length,
      );
    }
  } catch (err) {
    console.warn(
      '[ide-chat] 子 agent 任务表恢复失败:',
      err instanceof Error ? err.message : err,
    );
  }
}

/** 按窗口防抖的会话推送表（yunaWinId → 防抖函数） */
// info 已知取舍：窗口销毁后条目残留（防抖到期向已销毁窗口推送被 pushIdeChatEvent 静默丢弃，
// 无功能影响仅少量内存驻留）；清理需窗口 close 生命周期联动，收益不足以引入跨模块事件
const sessionSyncByWin = new Map<string, (threadId: string) => void>();

/** 触发某窗口的会话快照防抖推送（无窗口身份时立即推送一次） */
function scheduleAgentSessionSync(yunaWinId: string, threadId: string): void {
  if (!yunaWinId) {
    pushAgentSessionSync(yunaWinId, threadId);
    return;
  }
  const existing = sessionSyncByWin.get(yunaWinId);
  if (existing) {
    existing(threadId);
    return;
  }
  // info createDebouncedSync 的 push 回调注入窗口 id，防抖函数对外仅暴露 threadId 入参
  const debounced = createDebouncedSync<string>(
    AGENT_SESSION_SYNC_DEBOUNCE_MS,
    (winId, thread) => pushAgentSessionSync(winId, thread),
  );
  const wrapped = (thread: string) => debounced(yunaWinId, thread);
  sessionSyncByWin.set(yunaWinId, wrapped);
  wrapped(threadId);
}

/**
 * 同步线程会话条目（轮次开始时登记 running 并落库推送）
 * @param yunaWinId 触发窗口（推送路由用）
 * @param threadId 线程 id
 * @param lastUserText 最近用户消息文本（输入摘要）
 */
function beginAgentSessionEntry(
  yunaWinId: string,
  threadId: string,
  lastUserText: string,
): void {
  try {
    const snapshot = readSnapshot();
    snapshot.agentSessions[threadId] = deriveStartedEntry(
      threadId,
      { lastUserText, lastAssistantText: '' },
      Date.now(),
    );
    writeSnapshot(snapshot);
    scheduleAgentSessionSync(yunaWinId, threadId);
  } catch (err) {
    // info 快照登记失败不阻塞对话轮
    console.error('[ide-chat] 会话条目登记失败:', err);
  }
}

/**
 * 同步线程会话条目（轮次结束时更新状态并落库推送）
 * @param params.outcome completed=正常完成 failed=错误 aborted=用户中止
 */
function finishAgentSessionEntry(
  yunaWinId: string,
  threadId: string,
  params: {
    outcome: 'completed' | 'failed' | 'aborted';
    error?: string | null;
    lastUserText: string;
    lastAssistantText: string;
  },
): void {
  try {
    const snapshot = readSnapshot();
    snapshot.agentSessions[threadId] = deriveFinishedEntry(
      snapshot.agentSessions[threadId],
      {
        threadId,
        outcome: params.outcome,
        error: params.error ?? null,
        sample: {
          lastUserText: params.lastUserText,
          lastAssistantText: params.lastAssistantText,
        },
        now: Date.now(),
      },
    );
    writeSnapshot(snapshot);
    scheduleAgentSessionSync(yunaWinId, threadId);
  } catch (err) {
    // info 快照落库失败不阻塞对话轮收尾
    console.error('[ide-chat] 会话条目收尾失败:', err);
  }
}

/**
 * 组装渲染层 AgentSessionSnapshot 形状（单 agent 场景）
 * @returns 无条目时返回 null（与渲染层空态语义一致）
 */
function buildAgentSessionSnapshot(
  threadId: string,
  entry: IdeAgentSessionEntry,
): Record<string, unknown> {
  return {
    agents: {
      [entry.id]: {
        id: entry.id,
        parentAgentId: null,
        parentToolCallId: '',
        title: 'IDE Agent',
        runProfile: 'full',
        background: false,
        status: entry.status,
        lastOutputSummary: entry.lastOutputSummary,
        lastInputSummary: entry.lastInputSummary,
        lastResultSummary: entry.lastResultSummary,
        transcriptPath: null,
        startedAt: entry.startedAt,
        updatedAt: entry.updatedAt,
        closedAt: entry.closedAt,
        contextMode: 'none',
        contextTurns: null,
        childAgentIds: [],
        lastError: entry.lastError,
        messages: [],
      },
    },
    pendingUserInput: null,
  };
}

/** boot 期孤儿会话 reconcile（running/waiting_input → failed；失败不阻塞启动） */
function reconcileAgentSessionsOnBoot(): void {
  try {
    const snapshot = readSnapshot();
    const updates = reconcileOrphanEntries(snapshot.agentSessions, Date.now());
    if (updates.length === 0) {
      return;
    }
    for (const { key, entry } of updates) {
      snapshot.agentSessions[key] = entry;
    }
    writeSnapshot(snapshot);
    console.log(
      `[ide-chat] 会话孤儿条目已 reconcile: count=${updates.length}`,
    );
  } catch (err) {
    // info reconcile 失败不阻塞启动
    console.error('[ide-chat] 会话孤儿 reconcile 失败:', err);
  }
}

// info 模块加载即执行 boot reconcile（幂等：无孤儿时零写入）
reconcileAgentSessionsOnBoot();
// info 模块加载即恢复子 agent 任务表（重启后抽屉回放数据源）
restoreSubAgentTasksOnBoot();
// info 模块加载即注册通知点击回调：聚焦窗口后复刻 threads:select 语义定位会话
registerIdeChatNotifyClickHandler(focusIdeThreadForWindow);

/**
 * 判定线程是否仍有活跃信号（拉取时对账用，防孤儿误杀）
 * 四重信号：运行轮 / 团队会话 / 活跃子任务 / 挂起交互门 / ACP 绑定运行态
 */
function isAgentThreadActive(threadId: string): boolean {
  // info 对话轮 / 团队会话运行中
  if (isIdeChatRunning(threadId) || isTeamSessionRunning(threadId)) {
    return true;
  }
  // info 活跃子 Agent 任务（TaskCreate 后台收尾等）
  if (hasActiveSubAgentTaskForThread(threadId)) {
    return true;
  }
  // info 挂起交互门（活 waiter + 快照恢复态门）：等用户响应期间不算孤儿
  const snapshot = readSnapshot();
  const gates = mergePendingInteractionSources(
    listPendingInteractionsForThread(threadId),
    snapshot.pendingInteractions[threadId] ?? [],
  );
  if (gates.length > 0) {
    return true;
  }
  // info ACP 绑定会话不走 runningTurns：以运行态快照兜底（回合中/挂权限/排队均算活跃）
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getAcpRuntimeSnapshotForThread } = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
    const acp = getAcpRuntimeSnapshotForThread(threadId);
    if (
      acp &&
      (acp.turnActive || acp.pendingPermissions.length > 0 || acp.queue.length > 0)
    ) {
      return true;
    }
  } catch {
    // info ACP 模块不可用（测试环境）：跳过该信号
  }
  return false;
}

/**
 * 拉取时对账：将快照中无活跃信号的孤儿条目收敛为 failed 并落库推送
 * @param snapshot 当前快照（就地修改 agentSessions）
 * @param yunaWinId 发起窗口（收敛推送路由）
 * @param threadIds 参与对账的线程集合
 * @returns 是否发生收敛
 */
function reconcileStaleAgentSession(
  snapshot: IdeChatSnapshot,
  yunaWinId: string,
  threadIds: string[],
): boolean {
  const candidateEntries: Record<string, IdeAgentSessionEntry> = {};
  for (const threadId of threadIds) {
    const entry = snapshot.agentSessions[threadId];
    if (entry) {
      candidateEntries[threadId] = entry;
    }
  }
  const updates = reconcileStaleEntriesOnFetch(
    candidateEntries,
    isAgentThreadActive,
    Date.now(),
  );
  if (updates.length === 0) {
    return false;
  }
  for (const { key, entry } of updates) {
    snapshot.agentSessions[key] = entry;
  }
  writeSnapshot(snapshot);
  for (const { key } of updates) {
    scheduleAgentSessionSync(yunaWinId, key);
  }
  return true;
}

/** 通知点击定位：复刻 threads:select 语义（登记焦点 + 定向推送焦点变更事件） */
export function focusIdeThreadForWindow(yunaWinId: string, threadId: string): void {
  const snapshot = readSnapshot();
  writeCurrentId(snapshot, yunaWinId, threadId || null);
  writeSnapshot(snapshot);
  pushIdeChatEvent(yunaWinId, { type: 'threads_focus_changed', threadId });
}

/** RPC 请求动作 → 参数元组 */
export type IdeChatRpcReq = {
  action?: string;
  args?: unknown[];
};

/** 渠道编排复用的线程运行态查询出口 */
export { isIdeChatRunning };

/** RPC 响应（各 action 自有形状，统一 ok 标记） */
export type IdeChatRpcResp = {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeChatRpcReq, IdeChatRpcResp>;

/** 读取动作入参（args 元组按位解构） */
function argAt(args: unknown[] | undefined, index: number): unknown {
  return Array.isArray(args) ? args[index] : undefined;
}

/** 将未知值收窄为字符串（非法回退空串） */
function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 将未知值收窄为 parts 数组（非数组返回 undefined） */
function asParts(value: unknown): unknown[] | undefined {
  return Array.isArray(value) && value.length > 0 ? value : undefined;
}

/** 将未知值收窄为字符串数组（过滤非字符串项；空数组返回 undefined） */
function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const list = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  return list.length > 0 ? list : undefined;
}

/** 将未知值收窄为续跑原因（白名单校验；非法返回 undefined） */
function asContinuationReason(value: unknown): ContinuationReason | undefined {
  return value === 'transport-truncated' ||
    value === 'paused-turn' ||
    value === 'empty-stop' ||
    value === 'budget' ||
    value === 'inline-edit' ||
    value === 'unexpected-stop' ||
    value === 'unfinished-todo' ||
    value === 'manual-continue'
    ? value
    : undefined;
}

/**
 * 解析渲染层传入的知识库 id 列表
 * 过滤非正整数并按数值去重，非法输入返回 undefined（零注入）
 * @param value chat:send 载荷中的 knowledgeBaseIds
 */
function parseKnowledgeBaseIds(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const ids = Array.from(
    new Set(
      value
        .filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0)
        .slice(0, 20),
    ),
  );
  return ids.length > 0 ? ids : undefined;
}

/**
 * 解析渲染层传入的知识库文档项 id 列表
 * 过滤空字符串并按值去重，非法输入返回 undefined（零注入）
 * @param value chat:send 载荷中的 knowledgeItemIds
 */
function parseKnowledgeItemIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const ids = Array.from(
    new Set(
      value
        .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        .map((id) => id.trim())
        .slice(0, 50),
    ),
  );
  return ids.length > 0 ? ids : undefined;
}

/**
 * 解析按轮联网开关
 * 仅显式布尔值生效；缺省/非法值返回 undefined（维持既有工具面）
 * @param value chat:send / queue:enqueue 载荷中的 webSearch
 */
function parseWebSearch(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** 从用户消息派生自动命名标题（超长截断） */
function deriveAutoTitle(text: string): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return DEFAULT_THREAD_TITLE;
  }
  return normalized.length > AUTO_TITLE_MAX_CHARS
    ? `${normalized.slice(0, AUTO_TITLE_MAX_CHARS)}…`
    : normalized;
}

/**
 * 模型生成标题异步升级（fire-and-forget；手动重命名竞态守卫 + 静默失败回落截断标题）
 * @param yunaWinId 宿主窗口（标题变更后推送 threads 刷新事件）
 * @param threadId 线程 id
 * @param userText 首条用户消息
 * @param assistantPreview 助手首答开头
 * @param modelId 渲染层选择的模型条目 id（缺省回落默认模型）
 */
async function upgradeThreadTitleByModel(
  yunaWinId: string,
  threadId: string,
  userText: string,
  assistantPreview: string,
  modelId?: string,
): Promise<void> {
  try {
    const generated = await generateIdeThreadTitle({
      ...(modelId ? { modelId } : {}),
      threadId,
      userText,
      assistantPreview,
    });
    if (!generated) {
      return;
    }
    const snapshot = readSnapshot();
    const target = snapshot.threads.find((t) => t.id === threadId);
    // info 竞态守卫：期间被手动重命名（titleSource=manual 或 title 不再等于截断兜底值）则不覆盖
    if (
      !target ||
      target.titleSource === 'manual' ||
      target.title !== deriveAutoTitle(userText)
    ) {
      return;
    }
    target.title = generated;
    writeSnapshot(snapshot);
    // info 标题升级完成：广播到全部 async 窗口（渲染层 thread_title_updated 消费刷新列表）
    broadcastToYunaWindows('ide-chat:event', {
      type: 'thread_title_updated',
      threadId,
      title: generated,
    });
  } catch {
    // info 静默失败：截断兜底标题继续生效
  }
}

/** 标题漂移判定已结算到的操作员提示数（线程级；进程内缓存，重启后重新累计） */
const titleDriftPromptCursor = new Map<string, number>();

/** 会话消息最小读取面（漂移判定只读角色、正文与元数据） */
type TitleDriftMessageLike = {
  /** 角色 */
  role: string;
  /** 正文 */
  content?: string;
  /** 附加元数据 */
  meta?: unknown;
};

/**
 * 判断消息是否为真实操作员提示：排除压缩卡、压缩分隔线、命令原文与系统通知。
 * @param message 会话消息
 * @returns 操作员提示 true
 */
function isTitleDriftOperatorPrompt(message: TitleDriftMessageLike): boolean {
  if (message.role !== 'user') {
    return false;
  }
  const meta =
    message.meta && typeof message.meta === 'object' && !Array.isArray(message.meta)
      ? (message.meta as {
          compaction?: unknown;
          compactionDivider?: unknown;
          compactCommand?: unknown;
          systemEvent?: unknown;
          voiceBrief?: unknown;
        })
      : undefined;
  if (meta?.compaction !== undefined || meta?.compactionDivider !== undefined) {
    return false;
  }
  if (
    meta?.compactCommand === true ||
    meta?.systemEvent === true ||
    meta?.voiceBrief !== undefined
  ) {
    return false;
  }
  return String(message.content ?? '').trim().length > 0;
}

/**
 * 会话消息转漂移窗口输入：用户只取真实提示，助手结构化正文展开为可读文本。
 * @param messages 会话消息
 * @returns 漂移窗口输入
 */
function toTitleDriftSourceMessages(
  messages: readonly TitleDriftMessageLike[],
): TitleDriftSourceMessage[] {
  const out: TitleDriftSourceMessage[] = [];
  for (const message of messages) {
    if (message.role === 'user') {
      if (isTitleDriftOperatorPrompt(message)) {
        out.push({ role: 'user', text: String(message.content ?? '') });
      }
      continue;
    }
    if (message.role === 'assistant') {
      const text = flattenStructuredAssistantText(String(message.content ?? ''));
      if (text.trim()) {
        out.push({ role: 'assistant', text });
      }
    }
  }
  return out;
}

/**
 * 尾部压缩跨 provider 不可回放时按原消息重新展开历史。
 *
 * 只有 OpenAI Responses 线路的原生压缩产物是 provider 绑定载荷；换到无法回放的
 * provider/协议时，尾部压缩不得作为折叠边界，需用会话条目重建其原消息。
 *
 * @param threadId 线程 id
 * @param history 当前快照历史消息
 * @returns 重新展开后的历史；无需展开时原样返回
 */
function reexpandUnreplayableTrailingCompaction(
  threadId: string,
  history: readonly IdeChatMessage[],
): IdeChatMessage[] {
  const last = history[history.length - 1];
  const compaction = last?.meta?.compaction;
  // info 仅尾部原生压缩卡参与（含 provider 身份才可判定跨 provider 回放）
  if (!last || !compaction || compaction.line !== 'native' || !compaction.provider) {
    return [...history];
  }
  const resolution = resolveIdeModelRuntimeConfig(undefined, threadId);
  if (!resolution.ok || !('config' in resolution)) {
    return [...history];
  }
  const reader = {
    provider: resolution.config.vendorId,
    apiProtocol: resolution.config.apiProtocol,
  };
  const entries = getCachedSessionEntries(threadId) ?? [];
  if (entries.length === 0) {
    return [...history];
  }
  // info 按父链重建分支后判断尾部压缩是否可回放
  const plan = planTrailingReexpand({ entries: buildBranch(entries), reader });
  if (!plan.reexpanded) {
    return [...history];
  }
  const view = deriveCurrentView(plan.entries);
  const viewIds = new Set(view.messages.map((message) => message.id));
  // info 磁盘视图与快照合并：视图全量采纳，快照独有（尚未镜像）消息按 id 去重追加
  const snapshotOnly = history.filter((message) => !viewIds.has(message.id));
  aiLogger.info(
    `[ide-chat] 尾部原生压缩跨 provider 不可回放，按原消息重新展开: thread=${threadId}, dropped=${plan.droppedEntryId ?? ''}, restored=${view.messages.length}`,
  );
  return [...(view.messages as unknown as IdeChatMessage[]), ...snapshotOnly];
}

/**
 * 解析标题漂移判官模型：判官角色优先，其次标题角色，最后回落会话模型。
 * @param threadId 线程 id
 * @param modelId 会话模型条目 id（可选）
 * @returns 运行时配置；全部不可用 null
 */
function resolveTitleDriftModelConfig(
  threadId: string,
  modelId?: string,
): AIAssistantRuntimeConfig | null {
  const judge = resolveIdeAuxiliaryModelConfig('judge', threadId);
  if (judge) {
    return judge;
  }
  const title = resolveIdeAuxiliaryModelConfig('title', threadId);
  if (title) {
    return title;
  }
  if (!modelId) {
    return null;
  }
  const resolution = resolveIdeModelRuntimeConfig(modelId, threadId);
  return resolution.ok && 'config' in resolution ? resolution.config : null;
}

/**
 * 标题漂移刷新：达到间隔后先判标题是否仍贴合最近对话；
 * 判官不可用不结算（下次收尾再问），判为漂移才按最近对话重生成标题。
 * @param params 宿主窗口、线程与模型条目 id
 */
async function maybeRefreshThreadTitleByDrift(params: {
  yunaWinId: string;
  threadId: string;
  modelId?: string;
}): Promise<void> {
  const snapshot = readSnapshot();
  const target = snapshot.threads.find((t) => t.id === params.threadId);
  // info 线程缺失/手动命名：清理计数，停止漂移刷新
  if (!target || target.titleSource === 'manual') {
    titleDriftPromptCursor.delete(params.threadId);
    return;
  }
  // info 默认占位（首轮尚未命名）不参与漂移刷新
  if (target.title === DEFAULT_THREAD_TITLE) {
    return;
  }
  const source = toTitleDriftSourceMessages(snapshot.messages[params.threadId] ?? []);
  const userPromptCount = source.filter((turn) => turn.role === 'user').length;
  const lastChecked = titleDriftPromptCursor.get(params.threadId) ?? 0;
  if (!shouldCheckTitleDrift({ userPromptCount, lastCheckedPromptCount: lastChecked })) {
    return;
  }
  const recent = buildTitleDriftTurns(source);
  if (recent.length === 0) {
    return;
  }
  const modelConfig = resolveTitleDriftModelConfig(params.threadId, params.modelId);
  if (!modelConfig) {
    return;
  }
  const drifted = await judgeTitleDrift({ title: target.title, recent, modelConfig });
  // info 判官不可用/无法解析：保留计数，下次收尾再问
  if (drifted === undefined) {
    return;
  }
  titleDriftPromptCursor.set(params.threadId, userPromptCount);
  if (!drifted) {
    return;
  }
  const generated = await generateIdeThreadTitle({
    ...(params.modelId ? { modelId: params.modelId } : {}),
    threadId: params.threadId,
    userText: renderTitleDriftContext(recent),
  });
  if (!generated) {
    return;
  }
  const fresh = readSnapshot();
  const freshTarget = fresh.threads.find((t) => t.id === params.threadId);
  // info 竞态守卫：判定期间被手动命名或标题已变则放弃覆盖
  if (
    !freshTarget ||
    freshTarget.titleSource === 'manual' ||
    freshTarget.title !== target.title
  ) {
    return;
  }
  freshTarget.title = generated;
  writeSnapshot(fresh);
  broadcastToYunaWindows('ide-chat:event', {
    type: 'thread_title_updated',
    threadId: params.threadId,
    title: generated,
  });
}

/**
 * 首条用户消息落库即播种标题：截断占位（titleSource=auto）+ fire-and-forget 模型升级。
 * 中断轮（onPersistPartial）不再丢标题；onFinish 既有命名分支因 title 已非默认值自然跳过。
 * @param snapshot 当前会话快照
 * @param yunaWinId 宿主窗口（标题变更后推送 threads 刷新事件）
 * @param threadId 线程 id
 * @param userText 首条用户消息可见文本
 * @param modelId 渲染层选择的模型条目 id
 */
function maybeSeedThreadTitle(
  snapshot: IdeChatSnapshot,
  yunaWinId: string,
  threadId: string,
  userText: string,
  modelId?: string,
): void {
  seedThreadTitle(
    {
      target: snapshot.threads.find((t) => t.id === threadId),
      userText,
      modelId,
    },
    {
      defaultTitle: DEFAULT_THREAD_TITLE,
      deriveAutoTitle,
      persist: () => writeSnapshot(snapshot),
      upgrade: (text, id) => {
        void upgradeThreadTitleByModel(yunaWinId, threadId, text, '', id);
      },
    },
  );
}

/** IDE 设置快照中团队字段形状（渲染层 TeamSettings 的宽松读取） */
type IdeTeamSettingsSnapshot = Record<string, unknown>;

/** 从设置存储读取团队配置（未配置时返回空对象；复用 settingsRpc 同一 store 实例保证路径一致） */
function readTeamSettings(): IdeTeamSettingsSnapshot {
  const snapshot = settingsStore.get(StoreStorageKey.IdeYunaSettingsStore) as
    | Record<string, unknown>
    | undefined;
  const team = snapshot?.team;
  return team && typeof team === 'object' ? (team as IdeTeamSettingsSnapshot) : {};
}

/** 设置字段宽松取值（unknown → string | undefined） */
function teamStringField(team: IdeTeamSettingsSnapshot, key: string): string | undefined {
  const value = team[key];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** 设置字段宽松取布尔 */
function teamBoolField(team: IdeTeamSettingsSnapshot, key: string): boolean | undefined {
  const value = team[key];
  return typeof value === 'boolean' ? value : undefined;
}

/** 专家 roleType 宽松解析 */
function teamRoleTypeField(
  raw: unknown,
): 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom' {
  const value = String(raw ?? '').trim();
  const valid = ['team_lead', 'frontend', 'backend', 'qa', 'reviewer', 'custom'];
  return (valid as string[]).includes(value)
    ? (value as 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom')
    : 'custom';
}

/** 专家条目宽松读取（渲染层 TeamExpertConfig → IdeTeamExpert；id/name 缺失返回 null） */
function toIdeTeamExpert(raw: unknown): {
  id: string;
  name: string;
  roleType: 'team_lead' | 'frontend' | 'backend' | 'qa' | 'reviewer' | 'custom';
  assignmentKey?: string;
  systemPrompt: string;
  preferredModelId?: string;
  enabled?: boolean;
  allowedTools?: string[];
} | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id : '';
  const name = typeof rec.name === 'string' ? rec.name : '';
  if (!id || !name) {
    return null;
  }
  // info 工具白名单（字符串数组，trim 去空）
  const allowedTools = Array.isArray(rec.allowedTools)
    ? rec.allowedTools
        .map((t) => (typeof t === 'string' ? t.trim() : ''))
        .filter((t) => t.length > 0)
    : undefined;
  return {
    id,
    name,
    roleType: teamRoleTypeField(rec.roleType),
    ...(typeof rec.assignmentKey === 'string' ? { assignmentKey: rec.assignmentKey } : {}),
    systemPrompt: typeof rec.systemPrompt === 'string' ? rec.systemPrompt : '',
    ...(typeof rec.preferredModelId === 'string' && rec.preferredModelId.trim()
      ? { preferredModelId: rec.preferredModelId.trim() }
      : {}),
    ...(rec.enabled === false ? { enabled: false } : {}),
    ...(allowedTools && allowedTools.length > 0 ? { allowedTools } : {}),
  };
}

/** 团队来源推断（与渲染层 inferTeamSource 一致：builtin 为缺省） */
function inferIdeTeamSource(team: IdeTeamSettingsSnapshot): 'builtin' | 'custom' {
  if (team.source === 'builtin' || team.source === 'custom') {
    return team.source;
  }
  if (team.useDefaults === false) {
    return 'custom';
  }
  if (Array.isArray(team.experts)) {
    return 'custom';
  }
  if (team.presetId || team.presetExpertSnapshots) {
    return 'custom';
  }
  return 'builtin';
}

/** 内置角色级模型覆盖解析：override → 全局模型 → 专家自带首选模型（与渲染层保存语义一致） */
function resolveBuiltinPreferredModelId(
  team: IdeTeamSettingsSnapshot,
  expertId: string,
  fallbackModelId?: string,
): string | undefined {
  const overrides = team.builtinExpertModelOverrides;
  const rawOverride =
    overrides && typeof overrides === 'object' && !Array.isArray(overrides)
      ? (overrides as Record<string, unknown>)[expertId]
      : undefined;
  if (typeof rawOverride === 'string' && rawOverride.trim()) {
    return rawOverride.trim();
  }
  const globalModelId = teamStringField(team, 'builtinGlobalModelId');
  if (globalModelId) {
    return globalModelId;
  }
  return fallbackModelId?.trim() || undefined;
}

/**
 * builtin 来源专家装配：内置目录全量专家为基座，按 id 合并用户保存列表（用户字段优先），
 * 目录外保存项（用户新增自定义角色）追加，最后应用角色级模型覆盖并过滤禁用/空 prompt 项
 */
function buildBuiltinExperts(
  team: IdeTeamSettingsSnapshot,
  savedExperts: IdeTeamExpert[],
): IdeTeamExpert[] {
  const catalog = scanBuiltinTeamCatalogSync();
  if (catalog.experts.length === 0) {
    // info 内置目录不可用时退化为用户保存列表（仍走覆盖链），留告警便于排查
    aiLogger.warn(`[ide-team] 内置专家目录缺失，团队 roster 回退保存列表: ${catalog.error ?? 'unknown'}`);
  }
  const savedById = new Map(savedExperts.map((expert) => [expert.id, expert]));
  // info 以内置目录为基座合并：保存项覆盖同 id 内置项（空字段回退内置默认）
  const merged: IdeTeamExpert[] = catalog.experts.map((item: BuiltinTeamExpertDef): IdeTeamExpert => {
    const base: IdeTeamExpert = {
      id: item.id,
      name: item.name,
      roleType: item.roleType,
      assignmentKey: item.assignmentKey,
      systemPrompt: item.systemPrompt,
    };
    const saved = savedById.get(item.id);
    if (!saved) {
      return base;
    }
    return {
      ...base,
      ...saved,
      name: saved.name.trim() || base.name,
      systemPrompt: saved.systemPrompt.trim() || base.systemPrompt,
      ...(String(saved.assignmentKey ?? '').trim() ? {} : { assignmentKey: base.assignmentKey }),
    };
  });
  // info 目录外的保存项追加到队尾（保持"内置在前、自定义在后"的编排顺序）
  const builtinIds = new Set(catalog.experts.map((expert) => expert.id));
  for (const saved of savedExperts) {
    if (!builtinIds.has(saved.id)) {
      merged.push(saved);
    }
  }
  // info 应用角色级模型覆盖链并过滤禁用/空 prompt 项
  return merged
    .map((expert) => ({
      ...expert,
      preferredModelId: resolveBuiltinPreferredModelId(team, expert.id, expert.preferredModelId),
    }))
    .filter((expert) => expert.enabled !== false && expert.systemPrompt.trim().length > 0);
}

/** 命名评审专家归一（builtin 来源时缺 preferredModelId 回退全局模型；禁用专家返回 null） */
function toNamedReviewer(
  raw: unknown,
  source: 'builtin' | 'custom',
  globalModelId: string | undefined,
): IdeTeamExpert | null {
  if (raw === null) {
    return null;
  }
  const expert = toIdeTeamExpert(raw);
  if (!expert || expert.enabled === false) {
    return null;
  }
  if (source === 'builtin' && !expert.preferredModelId && globalModelId) {
    return { ...expert, preferredModelId: globalModelId };
  }
  return expert;
}

/** 组装编排器消费的团队设置（从设置存储宽松归一；builtin 来源由主进程装配全量 roster） */
function buildIdeTeamSettings(): IdeTeamSettings {
  const team = readTeamSettings();
  const savedExperts = Array.isArray(team.experts)
    ? team.experts.map(toIdeTeamExpert).filter((e): e is IdeTeamExpert => e !== null)
    : [];
  const source = inferIdeTeamSource(team);
  // info builtin 来源装配内置目录全量专家（含模型覆盖链）；custom 来源沿用保存列表
  const experts = source === 'builtin' ? buildBuiltinExperts(team, savedExperts) : savedExperts;
  const globalModelId = teamStringField(team, 'builtinGlobalModelId');
  return {
    ...(experts.length > 0 ? { experts } : {}),
    ...(globalModelId ? { builtinGlobalModelId: globalModelId } : {}),
    // info 单批并发度装配（此前断链：preset/保存值到不了 orchestrator，恒为缺省 3）
    ...(team.maxParallelExperts !== undefined && Number.isFinite(Number(team.maxParallelExperts))
      ? { maxParallelExperts: Math.floor(Number(team.maxParallelExperts)) }
      : {}),
    ...(teamBoolField(team, 'requirePlanApproval') !== undefined
      ? { requirePlanApproval: teamBoolField(team, 'requirePlanApproval') }
      : {}),
    ...(teamBoolField(team, 'enablePreflightReview') !== undefined
      ? { enablePreflightReview: teamBoolField(team, 'enablePreflightReview') }
      : {}),
    ...(teamBoolField(team, 'enableSimpleGoalShortCircuit') !== undefined
      ? { enableSimpleGoalShortCircuit: teamBoolField(team, 'enableSimpleGoalShortCircuit') }
      : {}),
    ...(typeof team.taskSchedulingStrategy === 'string' &&
    ['fifo', 'round-robin', 'least-busy', 'dependency-first', 'capability-match'].includes(
      team.taskSchedulingStrategy,
    )
      ? {
          taskSchedulingStrategy: team.taskSchedulingStrategy as IdeTeamSettings['taskSchedulingStrategy'],
        }
      : {}),
    ...(team.planReviewer !== undefined
      ? { planReviewer: toNamedReviewer(team.planReviewer, source, globalModelId) }
      : {}),
    ...(team.deliveryReviewer !== undefined
      ? { deliveryReviewer: toNamedReviewer(team.deliveryReviewer, source, globalModelId) }
      : {}),
  };
}

/**
 * 渲染线程对话历史为规划上下文文本块（团队规划/重规划用）
 * 取最近 20 条消息，role 前缀 + 每条截断 800 字符；空线程返回 undefined
 */
function renderThreadHistoryForPlanning(threadId: string): string | undefined {
  const snapshot = readSnapshot();
  const messages = snapshot.messages[threadId] ?? [];
  const recent = messages.slice(-20);
  if (recent.length === 0) {
    return undefined;
  }
  const rendered = recent
    .map((m) => {
      const role = m.role === 'user' ? '用户' : '助手';
      // info 结构化 assistant 消息先展开为可读轨迹：序列化 JSON 噪声会挤掉有效文本并污染规划输入
      const content = (
        m.role === 'assistant'
          ? flattenStructuredAssistantText(m.content ?? '')
          : String(m.content ?? '')
      ).trim();
      if (!content) {
        return null;
      }
      const clipped =
        content.length > 800 ? `${content.slice(0, 800)}…（已截断）` : content;
      return `[${role}] ${clipped}`;
    })
    .filter((s): s is string => s !== null)
    .join('\n\n');
  return rendered || undefined;
}

/**
 * 团队轮次派发（chat:send mode:'team' 分流；用户消息已由 startChatSend 落库）
 * @param featureTurn 已校验的特性信封（合法时随规划上下文承载）
 */
function dispatchTeamTurn(
  yunaWinId: string,
  threadId: string,
  text: string,
  payload: Record<string, unknown>,
  featureTurn?: FeatureTurnInput,
  userMessageId?: string,
): IdeChatRpcResp {
  // info 工作区根按线程归属解析：切工作区不漂移团队会话作用域
  const snapshot = readSnapshot();
  const workspaceRoot = resolveThreadWorkspaceRoot(snapshot, threadId, yunaWinId);
  // info 多根参考根：按线程归属身份取（与 workspaceRoot 同口径）——只读清单全量透传，可写根按 referencesEditable 门禁过滤
  const referenceRoots = resolveReferenceRoots(
    resolveThreadWorkspaceIdentity(snapshot, threadId, yunaWinId),
    workspaceRoot,
  );
  // info 线程对话历史渲染（规划上下文；完整 messages 语义）
  const threadHistoryText = renderThreadHistoryForPlanning(threadId);
  // info 团队编排器无单 agent 轮次上下文通道：信封块随规划上下文承载，
  // info 且必须前置——下游按头部截断，尾部追加会在超长历史下被裁掉
  const planningHistoryText = composeTeamPlanningText(threadHistoryText, featureTurn);
  // info 团队轮实时快照起点（窗口重进按角色域恢复专家流式内容）
  beginLiveTurn(threadId, Date.now());
  return startTeamTurn({
    yunaWinId,
    threadId,
    text,
    ...(userMessageId ? { userMessageId } : {}),
    settings: buildIdeTeamSettings(),
    sessionModelId:
      typeof payload.modelId === 'string' && payload.modelId.trim()
        ? payload.modelId.trim()
        : undefined,
    workspaceRoot,
    referenceRoots,
    writableExtraRoots: isReferencesEditableEnabled() ? referenceRoots : [],
    streamNonce: typeof payload.streamNonce === 'number' ? payload.streamNonce : undefined,
    threadHistoryText: planningHistoryText,
    // info 用户本轮选中的知识库（注入 lead/专家 packet，供 kb__search 直接寻址）
    knowledgeBaseIds: parseKnowledgeBaseIds(payload.knowledgeBaseIds),
    // info 收尾回调复用单 agent 语义：assistant 消息落库 + 线程自动命名
    onFinish: (finalText) => {
      // info 空产出兜底：团队中止/空汇总时回落快照叙事，避免历史整轮只剩用户消息
      const persistedFinalText = resolveTeamTurnFinalText(
        finalText,
        getIdeTeamSessionSnapshot(threadId),
      );
      const next = readSnapshot();
      const target = next.threads.find((t) => t.id === threadId);
      if (target) {
        const assistantMessages = next.messages[threadId] ?? [];
        const assistantMessageId = createIdeChatMessageId('assistant');
        assistantMessages.push({
          id: assistantMessageId,
          role: 'assistant',
          content: persistedFinalText,
        });
        next.messages[threadId] = assistantMessages;
        target.updatedAt = Date.now();
        target.previewCount = assistantMessages.length;
        target.hasUserMessages = true;
        // info 团队路径与单 agent 相同 titleSource 状态机（manual 锁定 + auto 落库）
        if (target.title === DEFAULT_THREAD_TITLE && target.titleSource !== 'manual') {
          target.title = deriveAutoTitle(text);
          target.titleSource = 'auto';
          writeSnapshot(next);
          // info 标题升级使用渲染层所选模型条目 id（勿传线程 id，缺失回落默认模型）
          void upgradeThreadTitleByModel(
            yunaWinId,
            threadId,
            text,
            persistedFinalText,
            asString(payload.modelId) || undefined,
          );
        }
        writeSnapshot(next);
        // info 标题漂移判定：间隔到达后先判是否仍贴合最近对话，漂移才重生成
        void maybeRefreshThreadTitleByDrift({
          yunaWinId,
          threadId,
          modelId: asString(payload.modelId) || undefined,
        });
        // info 统一 append 入口：团队助手消息镜像到磁盘 JSONL
        appendSessionEntry(threadId);
        // info 回填本轮 assistant 消息 id：历史时间线按轮次锚定混排
        markTeamTurnAssistantMessage(threadId, userMessageId, assistantMessageId);
      }
      // info 团队回合结束触发队列出队：与单 agent onSettled 同语义
      scheduleQueueDrain(threadId);
    },
  });
}

/**
 * 团队轮次发送入口（chat:send mode:'team'）：用户消息落库后分流编排器
 * 与 startChatSend 同构，仅派发目标不同
 */
function startChatSendForTeam(
  yunaWinId: string,
  payload: Record<string, unknown>,
): IdeChatRpcResp {
  const threadId = asString(payload.threadId);
  const text = asString(payload.text);
  if (!threadId || !text.trim()) {
    return { ok: false, error: 'invalid-chat-send-payload' };
  }
  // info 特性信封解析：非法信封返回可区分错误（不落用户消息、不静默降级为 app）
  const featureEnvelope = extractFeatureTurnInput(payload);
  if (!featureEnvelope.ok) {
    return { ok: false, error: `invalid-feature-envelope:${featureEnvelope.error}` };
  }
  if (isTeamSessionRunning(threadId) || isIdeChatRunning(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  // info 用户显式发送即解除中止闸门（团队轮同样恢复自主开轮）
  clearAutoResumeFence(threadId);
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 用户消息先行落库（与单 agent 相同语义）；记录 id 作为团队轮次锚点
  const history = snapshot.messages[threadId] ?? [];
  const userMessageId = createIdeChatMessageId('user');
  history.push({
    id: userMessageId,
    role: 'user',
    content: text,
    ...(asParts(payload.parts) ? { parts: asParts(payload.parts) } : {}),
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  // info 用户消息落库即置位（实时扫描语义）：团队中止/空产出时 onFinish 不落库，
  // info 收尾置位缺口会让侧栏过滤丢掉活动线程行
  thread.hasUserMessages = true;
  // info 首条消息落库即播种标题（中断轮不再丢标题；onFinish 命名分支自然跳过）
  maybeSeedThreadTitle(snapshot, yunaWinId, threadId, text, asString(payload.modelId) || undefined);
  writeSnapshot(snapshot);
  // info 统一 append 入口：团队用户消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  return dispatchTeamTurn(yunaWinId, threadId, text, payload, featureEnvelope.value, userMessageId);
}

/**
 * 从 chat:send 载荷解析 creator 向导内置角色：
 * skillCreator/ruleCreator/subagentCreator 任一存在时返回对应角色标识
 */
function resolveCreatorBuiltinRole(payload: Record<string, unknown>): string | undefined {
  if (payload.skillCreator && typeof payload.skillCreator === 'object') {
    return 'skill-creator';
  }
  if (payload.ruleCreator && typeof payload.ruleCreator === 'object') {
    return 'rule-creator';
  }
  if (payload.subagentCreator && typeof payload.subagentCreator === 'object') {
    return 'subagent-creator';
  }
  return undefined;
}

/** 读取 creator 向导载荷中的用户附注（userNote 为模型真实轮次输入） */
function readCreatorUserNote(payload: Record<string, unknown>): string {
  for (const key of ['skillCreator', 'ruleCreator', 'subagentCreator'] as const) {
    const entry = payload[key];
    if (entry && typeof entry === 'object') {
      const note = (entry as Record<string, unknown>).userNote;
      if (typeof note === 'string') {
        return note;
      }
    }
  }
  return '';
}

/**
 * 读取 creator 向导载荷细节（作用域 / 预设 glob），透传服务层生成参数化角色提示
 */
function readCreatorDetail(payload: Record<string, unknown>): {
  scope?: 'user' | 'project';
  globPattern?: string;
} {
  const detail: { scope?: 'user' | 'project'; globPattern?: string } = {};
  for (const key of ['skillCreator', 'ruleCreator', 'subagentCreator'] as const) {
    const entry = payload[key];
    if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      if (obj.scope === 'user' || obj.scope === 'project') {
        detail.scope = obj.scope;
      }
      if (typeof obj.globPattern === 'string' && obj.globPattern.trim()) {
        detail.globPattern = obj.globPattern.trim();
      }
    }
  }
  return detail;
}

/**
 * 线程绑定工作区根解析（按线程归属解析作用域）：
 * 注入与抽取一律按线程归属工作区，兜底回退调用窗口身份，最后当前全局根——
 * 切换工作区不再漂移进行中/历史会话的记忆作用域与工具根目录。
 * 线程归属存储为身份键（folder:/untitled:/file: 前缀），此处还原为文件系统路径
 * 供下游 path.join 消费方（工具沙箱/记忆抽取/技能扫描）使用。
 */
export function resolveThreadWorkspaceRoot(
  snapshot: IdeChatSnapshot,
  threadId: string,
  yunaWinId?: string,
): string | undefined {
  return (
    workspaceRootFromIdentity(resolveThreadWorkspaceIdentity(snapshot, threadId, yunaWinId)) ??
    readIdeWorkspaceRoot() ??
    undefined
  );
}

/** 已提示过目录恢复的线程（每线程只提示一次，避免每轮重复提示） */
const threadWorkspaceRecoveryNotified = new Set<string>();

/**
 * 线程工作目录恢复
 *
 * 会话记录的目录缺失或无法进入（被删除/移动/权限变化）时回落到当前工作区根，
 * 并在目录确实迁移时触发一次工作区索引重建；警告文案只在该线程首次恢复时返回。
 */
export function recoverThreadWorkspaceRoot(input: {
  /** 线程 id（警告去重键） */
  threadId: string;
  /** 线程归属工作区根（记录值） */
  workspaceRoot: string | undefined;
}): { root: string | undefined; warning: string | null } {
  const { threadId, workspaceRoot } = input;
  if (!workspaceRoot) {
    return { root: workspaceRoot, warning: null };
  }
  const recovery = resolveSessionCwdRecovery({
    recordedCwd: workspaceRoot,
    currentCwd: readIdeWorkspaceRoot() ?? undefined,
    recordedAvailable: isValidWorkspaceDir(workspaceRoot),
  });
  if (!recovery) {
    return { root: workspaceRoot, warning: null };
  }
  if (recovery.rebuildIndex) {
    // info 迁移后索引只重建一次（同一迁移的重复调用由缓存层去重）
    rebaseWorkspaceFileIndex(recovery.recordedCwd, recovery.cwd);
  }
  if (!recovery.warning || threadWorkspaceRecoveryNotified.has(threadId)) {
    return { root: recovery.cwd, warning: null };
  }
  threadWorkspaceRecoveryNotified.add(threadId);
  return { root: recovery.cwd, warning: recovery.warning };
}

/** 线程最近派发窗口记忆（后台任务投递/steer 续跑的事件路由与 dispatchTurn 窗口身份来源） */
const threadWinByThread = new Map<string, string>();

/** 记录线程最近派发窗口（dispatchTurn/chat:steer 调用点写入） */
function rememberThreadWin(threadId: string, yunaWinId: string): void {
  if (yunaWinId) {
    threadWinByThread.set(threadId, yunaWinId);
  }
}

/**
 * 读取会话时重绑事件路由：仅当记忆窗口已失效（窗口关闭后重进）才改绑当前读取窗口。
 * 存活窗口的记忆不被其他窗口的后台读取（嵌入面板/桌宠等）抢占。
 * @param threadId 线程 id
 * @param yunaWinId 当前读取窗口 id
 */
function rebindThreadWinOnRead(threadId: string, yunaWinId: string): void {
  if (!threadId || !yunaWinId) {
    return;
  }
  if (!getYunaWindowById(yunaWinId)) {
    return;
  }
  const remembered = threadWinByThread.get(threadId);
  if (remembered && getYunaWindowById(remembered)) {
    return;
  }
  threadWinByThread.set(threadId, yunaWinId);
}

/** 读取线程派发窗口（记忆窗口已销毁时回退当前聚焦该线程的存活窗口并回写） */
function readThreadWin(threadId: string): string {
  const remembered = threadWinByThread.get(threadId);
  if (remembered) {
    // info 窗口关闭后记忆会指向已销毁实例：不校验会让事件永久投给死窗口（重进后收不到流）
    if (getYunaWindowById(remembered)) {
      return remembered;
    }
    threadWinByThread.delete(threadId);
  }
  const snapshot = readSnapshot();
  for (const [winId, cur] of Object.entries(snapshot.currentIdByWin)) {
    if (cur !== threadId) {
      continue;
    }
    if (!getYunaWindowById(winId)) {
      continue;
    }
    threadWinByThread.set(threadId, winId);
    return winId;
  }
  return '';
}

/**
 * 推送目标模式状态变更到线程所在窗口。
 * @param threadId 线程标识
 * @param goal 目标档案（null=目标已清除）
 * @param state 目标模式完整状态（缺省表示无挂载）
 */
export function pushGoalUpdatedEvent(
  threadId: string,
  goal: GoalModeState['goal'] | null,
  state: GoalModeState | undefined,
): void {
  pushIdeChatEvent(readThreadWin(threadId), {
    type: 'goal_updated',
    threadId,
    goal: goal ?? null,
    state: state ?? null,
  });
}

/**
 * 判定当前轮是否为后台任务投递轮（async_result / async_notify 通用）：
 * 末条 user 消息带投递旁注且标记「发起了本轮」即成立。
 * 必须看 initiatesTurn 标记：轮内折入（prepareStep / 停止边界）同样会往历史追加
 * 投递旁注 user 消息，那是「用户当前那一轮里的结果追加」而非轮次发起者；
 * 若只看旁注存在，续跑轮回看历史时会把用户那轮的延续误判为投递轮。
 */
function isDeliveryTurnMessage(messages: IdeChatMessage[]): boolean {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role === 'user') {
      return (
        message.meta?.asyncJob?.initiatesTurn === true ||
        message.meta?.asyncNotify?.initiatesTurn === true
      );
    }
  }
  return false;
}

/**
 * 后续轮派发（后台任务结果投递 / steer 消息续跑共用出口）：
 * 消息先行落库（async_result 携带 aside meta）→ 推事件触发渲染层刷新 → dispatchTurn 开新轮。
 * 抛错由调用方（派发泵/投递重试）按退避重试。
 */
async function dispatchFollowUpEntry(entry: IdeFollowUpEntry): Promise<void> {
  // info 用户中止闸门最后一道防线：系统投递（结果/通知/停滞提醒）不得越过中止开新轮；
  // info steer 是用户消息，不受闸门约束
  if (entry.kind !== 'steer' && isAutoResumeFenced(entry.threadId)) {
    return;
  }
  // info 代次二次校验：投递所属对话代次已变更（用户重写 / 主对话中止 / 线程删除）→
  // info 旧对话的回执不再开新轮（防旧 job 回执影响新对话的模型输出）
  if (
    entry.epochExempt !== true &&
    entry.epoch !== undefined &&
    entry.epoch !== getAsyncDeliveryEpoch(entry.threadId)
  ) {
    return;
  }
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === entry.threadId);
  if (!thread) {
    // info 线程已删除：抛错触发重试链（管理器死信上限兜底），不静默丢结果
    throw new Error('thread-not-found');
  }
  const history = snapshot.messages[entry.threadId] ?? [];
  const message: IdeChatMessage = {
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: entry.text,
    ...(entry.parts ? { parts: entry.parts } : {}),
    ...(entry.dshRequestId ? { dshRequestId: entry.dshRequestId } : {}),
    ...(entry.kind === 'async_result' && entry.job
      ? {
          meta: {
            asyncJob: {
              jobId: entry.job.id,
              type: entry.job.type,
              status: entry.job.status,
              startTime: entry.job.startTime,
              label: entry.job.label,
              origin: ASYNC_RESULT_ORIGIN,
              ...(entry.notice ? { notice: entry.notice } : {}),
              // info 本条投递发起了本轮（与轮内折入的结果追加区分）
              initiatesTurn: true,
            },
          },
        }
      : {}),
    ...(entry.kind === 'async_notify'
      ? {
          meta: {
            asyncNotify: {
              origin: ASYNC_NOTIFY_ORIGIN,
              ...(entry.notice ? { notice: entry.notice } : {}),
              // info 本条通知发起了本轮（与轮内折入的通知追加区分）
              initiatesTurn: true,
            },
          },
        }
      : {}),
  };
  history.push(message);
  snapshot.messages[entry.threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 统一 append 入口：后续轮投递消息镜像到磁盘 JSONL
  appendSessionEntry(entry.threadId);
  const winId = readThreadWin(entry.threadId);
  // info 渲染层刷新事件：投递卡片可见化 + 线程列表预览更新（载荷与轮级事件形状解耦）
  pushIdeChatEvent(winId, {
    type: 'async_job_update',
    threadId: entry.threadId,
    kind: entry.kind,
  });
  // info 投递轮透传原轮 modelId（随 job 行携带），防投递轮静默回落默认模型
  dispatchTurn(winId, entry.threadId, entry.text, entry.modelId ? { modelId: entry.modelId } : {});
}

/**
 * live steering 轮内消费的落库（仅写历史 + 推事件，不开新轮）：
 * 运行中轮经 prepareStep 提前消费的 steer 消息必须进入会话历史，
 * 否则工具结果标记引用的「随后的 steering 消息」在历史/重载中缺条不自洽。
 */
function persistSteerConsumedMessage(
  threadId: string,
  text: string,
  dshRequestId?: string,
  parts?: unknown[],
): void {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return;
  }
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
    ...(parts ? { parts } : {}),
    ...(dshRequestId ? { dshRequestId } : {}),
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 统一 append 入口：steer 消费消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  pushIdeChatEvent(readThreadWin(threadId), {
    type: 'async_job_update',
    threadId,
    kind: 'steer',
  });
}

/**
 * 后台结果轮内消费的落库（仅写历史 + 推事件，不开新轮）：
 * 运行中轮经 prepareStep / 停止边界折入的结果消息必须进入会话历史，否则重载会话时该投递消息缺条、
 * 与工具轨迹不自洽。meta.asyncJob 供渲染层投递卡片锚定任务信息。
 */
function persistAsyncResultConsumedMessage(
  threadId: string,
  message: BuiltAsyncResultMessage,
): void {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return;
  }
  const history = snapshot.messages[threadId] ?? [];
  const head = message.jobs[0];
  // info 同一任务结果只落一次可见卡片（投递重试/跨 prompt 合并不重复展示）
  if (
    head &&
    history.some(
      (item) =>
        item.role === 'user' &&
        item.meta?.asyncJob?.jobId === head.jobId,
    )
  ) {
    return;
  }
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: message.text,
    ...(head
      ? {
          meta: {
            asyncJob: {
              jobId: head.jobId,
              type: head.type,
              status: head.status,
              startTime: head.startTime,
              label: head.label ?? '',
              origin: ASYNC_RESULT_ORIGIN,
              notice: message.notice,
            },
          },
        }
      : {}),
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 统一 append 入口：后台结果消费消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  pushIdeChatEvent(readThreadWin(threadId), {
    type: 'async_job_update',
    threadId,
    kind: 'async_result',
  });
}

/**
 * 异步通知轮内消费落库（仅写历史 + 推事件，不开新轮）：
 * 运行中轮折入的 notify 命中消息必须进入会话历史，否则重载会话时该通知缺条。
 * meta.asyncNotify 供渲染层渲染系统事件卡而非普通用户气泡（与轮内折入的结果消息同语义）。
 */
function persistAsyncNotifyConsumedMessage(
  threadId: string,
  message: BuiltAsyncNotifyMessage,
): void {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return;
  }
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: message.text,
    meta: {
      asyncNotify: {
        origin: message.origin,
        ...(message.notice ? { notice: message.notice } : {}),
      },
    },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 统一 append 入口：通知消费消息镜像到磁盘 JSONL
  appendSessionEntry(threadId);
  pushIdeChatEvent(readThreadWin(threadId), {
    type: 'async_job_update',
    threadId,
    kind: 'async_notify',
  });
}

/**
 * provider 内容拒绝落盘：仅在分类为真实拒绝时写会话 custom 条目。
 * @param input 线程、模型身份与停止/错误上下文
 */
function persistProviderRefusalIfNeeded(input: {
  threadId: string;
  message?: string;
  provider?: string;
  model?: string;
  stopType?: string;
  stopReason?: string;
}): void {
  const refusal = classifyProviderFailure({
    ...(input.message ? { message: input.message } : {}),
    ...(input.stopType ? { stopType: input.stopType } : {}),
    ...(input.stopReason ? { stopReason: input.stopReason } : {}),
  });
  if (!refusal.isRefusal) {
    return;
  }
  const ctx = sessionStoreContext(input.threadId);
  if (!ctx) {
    return;
  }
  void appendProviderRefusalMark({
    root: ctx.root,
    meta: ctx.meta,
    threadId: input.threadId,
    provider: input.provider ?? '',
    model: input.model ?? '',
    ...(input.stopType ? { stopType: input.stopType } : {}),
    ...(input.stopReason ? { stopReason: input.stopReason } : {}),
    ...(input.message ? { message: input.message } : {}),
  }).catch((err: unknown) => {
    aiLogger.warn(
      `[ide-chat] provider 拒绝落盘失败: thread=${input.threadId} err=${err instanceof Error ? err.message : String(err)}`,
    );
  });
}

/** 模型回退落盘输入 */
interface ModelFallbackLogInput {
  /** 离开的模型 */
  from: string;
  /** 切换到的模型 */
  to: string;
  /** 触发原因 */
  trigger: string;
  /** 失败原因 */
  reason?: string;
  /** 请求标识 */
  requestId?: string;
}

/**
 * 模型回退写会话 custom 条目：重启后仍可读出 from/trigger/reason。
 * @param threadId 线程 id
 * @param input 回退上下文
 */
function persistModelFallbackEntry(
  threadId: string,
  input: ModelFallbackLogInput,
): void {
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  void enqueueJsonlWrite(threadId, () =>
    appendCustomEntry({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      data: {
        type: 'model_change',
        version: 1,
        from: input.from,
        to: input.to,
        fallback: {
          from: input.from,
          trigger: input.trigger,
          ...(input.reason ? { reason: input.reason } : {}),
        },
        ...(input.requestId ? { requestId: input.requestId } : {}),
      },
    }),
  );
}

/** 外部宿主合并后台结果时落库可见卡片（写历史 + 推事件，不开新轮） */
export function persistDeferredAsyncResultAside(
  threadId: string,
  message: BuiltAsyncResultMessage,
): void {
  persistAsyncResultConsumedMessage(threadId, message);
}

// info 后台任务日志：单文件 JSON，写盘原子；路径不可用时降级为空存储
setDapUserPluginsRoot(path.join(app.getPath('userData'), 'yuna-plugins'));
const asyncJobJournal = (() => {
  try {
    return createAsyncJobJournal(
      createFileJournalStorage(path.join(app.getPath('userData'), 'async-job-journal.json')),
    );
  } catch {
    return createAsyncJobJournal({ read: async () => null, write: async () => undefined });
  }
})();

// info worker 作业登记表接入同一日志：已结算作业跨重启保留
setWorkerAsyncJobJournal({
  start: (input) => asyncJobJournal.start(input),
  settle: (id, status, now) => asyncJobJournal.settle(id, status, now),
});

/**
 * 启动恢复：从任务日志还原最近已结算的 worker 作业
 */
async function restoreSettledWorkerJobs(): Promise<void> {
  try {
    const records = await asyncJobJournal.list();
    const restored = restoreWorkerAsyncJobs(records, { now: Date.now() });
    if (restored > 0) {
      aiLogger.info(`[ide-chat] worker 后台作业恢复: count=${restored}`);
    }
  } catch (err) {
    aiLogger.warn(
      `[ide-chat] worker 后台作业恢复失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * 启动恢复：把上次进程退出时仍在运行的后台任务转为中断回执
 */
async function recoverInterruptedAsyncJobs(): Promise<void> {
  try {
    const manager = getIdeAsyncJobManager();
    if (!manager) return;
    const plan = await asyncJobJournal.planInterrupted(Date.now());
    for (const item of plan.interrupted) {
      const reason =
        item.reason === 'resumed'
          ? `后台任务 ${item.record.id} 在进程退出前仍在运行，已中断；如仍需结果请重新执行。`
          : `后台任务 ${item.record.id} 心跳超时，已判定失活并中断。`;
      manager.restoreInterrupted({
        id: item.record.id,
        threadId: item.record.threadId,
        type: item.record.type,
        label: item.record.label || item.record.type,
        startTime: item.record.createdAt,
        ...(item.record.modelId ? { modelId: item.record.modelId } : {}),
        reason,
      });
      await asyncJobJournal.settle(item.record.id, 'failed', Date.now());
      // info 回执只补一次：标记已投递，下次启动不再重复恢复
      await asyncJobJournal.markDelivered(item.record.id, Date.now());
    }
    for (const record of plan.undelivered) {
      // info 已结算但结果未投递：补投中断回执，不重跑任务体（避免重复副作用）
      manager.restoreInterrupted({
        id: record.id,
        threadId: record.threadId,
        type: record.type,
        label: record.label || record.type,
        startTime: record.createdAt,
        ...(record.modelId ? { modelId: record.modelId } : {}),
        reason: `后台任务 ${record.id} 在重启前已结算但结果未投递，本次仅补投回执，不会重跑该命令。`,
      });
      await asyncJobJournal.markDelivered(record.id, Date.now());
    }
    const recoveredCount = plan.interrupted.length + plan.undelivered.length;
    if (recoveredCount > 0) {
      aiLogger.info(
        `[ide-chat] 后台任务恢复: interrupted=${plan.interrupted.length} undelivered=${plan.undelivered.length}`,
      );
    }
    await asyncJobJournal.prune();
  } catch (err) {
    aiLogger.warn(
      `[ide-chat] 后台任务中断恢复失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** 后台任务状态迁移合帧器（按窗口 500ms 合并，落帧推 jobs_changed） */
const asyncJobsChangeCoalescer = new JobChangeCoalescer({
  schedule: (run, delayMs) => {
    const timer = setTimeout(run, delayMs);
    (timer as { unref?: () => void }).unref?.();
    return { clear: () => clearTimeout(timer) };
  },
  flush: (winId, threadId) => {
    pushIdeChatEvent(winId, {
      type: 'async_job_update',
      threadId,
      kind: 'jobs_changed',
    });
  },
});
// info 进程退出前清理未落帧定时器，避免残留窗口句柄
app.once('before-quit', () => asyncJobsChangeCoalescer.dispose());

// info 后台任务接线装配（模块加载即生效）：线程运行态查询 + 派发出口 + 结算事件
initIdeAsyncJobs({
  isThreadRunning: (threadId) => isIdeChatRunning(threadId),
  // info 外部宿主线程（ACP 绑定/显式标记）或用户已中止（闸门置位）时空闲只暂存到下一轮，不自动开轮
  shouldDeferAutonomousTurn: (threadId) =>
    Boolean(readSnapshot().codeCliAcpBindings[threadId]) || isAutoResumeFenced(threadId),
  // info ACP 无轮内折入通道：始终走暂存；内置线程按运行态折入当前轮
  hasClientPromptInFlight: (threadId) =>
    readSnapshot().codeCliAcpBindings[threadId] ? false : isIdeChatRunning(threadId),
  // info 线程存在性判据（常驻服务完成通知的投递前提：来源线程已删除则丢弃）
  isThreadKnown: (threadId) => readSnapshot().threads.some((t) => t.id === threadId),
  dispatchFollowUp: (entry) => dispatchFollowUpEntry(entry),
  persistSteerConsumed: (threadId, text, dshRequestId, parts) =>
    persistSteerConsumedMessage(threadId, text, dshRequestId, parts),
  persistAsyncResultConsumed: (threadId, message) =>
    persistAsyncResultConsumedMessage(threadId, message),
  persistAsyncNotifyConsumed: (threadId, message) =>
    persistAsyncNotifyConsumedMessage(threadId, message),
  // info 子代理任务视图：任务树与文件变更数据源（按线程读取）
  listSubAgentJobViews: (threadId) => listSubAgentTaskJobViews(threadId),
  // info 任务日志钩子：开始/心跳/结算落盘（命令正文与输出不落盘）
  journal: {
    start: (input) => asyncJobJournal.start(input),
    heartbeat: (ids, now) => asyncJobJournal.heartbeat(ids, now),
    settle: (id, status, now) => asyncJobJournal.settle(id, status, now),
    deliver: (id, now) => asyncJobJournal.markDelivered(id, now),
  },
  onJobSettled: (info) => {
    // info 结算状态宽容归一：未知状态按失败处理，cancelled 保持独立（非错误取消）
    const status = readRpcAsyncSettlement(info) ?? 'failed';
    pushIdeChatEvent(readThreadWin(info.threadId), {
      type: 'async_job_update',
      threadId: info.threadId,
      kind: 'job_settled',
      jobId: info.jobId,
      status,
      label: info.label,
    });
    // info 任务结算后尝试出队：延迟一拍让结果投递先进后续轮队列（后续轮须先于用户队列派发）
    scheduleQueueDrain(info.threadId);
  },
  onJobsChanged: (changes) => {
    // info 仅状态迁移触发；同一窗口内多次迁移由合帧器合并为一次 jobs_changed
    for (const change of changes) {
      const winId = readThreadWin(change.threadId);
      if (winId) {
        asyncJobsChangeCoalescer.push(winId, change.threadId);
      }
    }
  },
});
// info 启动恢复：中断回执走同一投递通道（线程存在时最终以系统事件消息送达）
void recoverInterruptedAsyncJobs().then(() => restoreSettledWorkerJobs());

/** 单次启动最多冷恢复的子代理数（防一次性恢复风暴） */
const SUBAGENT_RESTORE_MAX_PER_BOOT = 3;

/**
 * 启动子代理冷恢复：按策略扫描 init sidecar，续跑未完成轮次。
 *
 * 扫描 init sidecar：跳过墓碑与已完成记录，默认 discard，设置开启 resume 才重建。
 */
async function restoreSubagentsFromDisk(): Promise<void> {
  const root = defaultSubagentTranscriptRoot();
  if (!root) {
    return;
  }
  const policy =
    readAgentSettingsSnapshot().backgroundTaskRevive === 'resume' ? 'resume' : 'discard';
  try {
    const [records, tombstonedKeys] = await Promise.all([
      listSubagentInits(root),
      listSubagentTombstoneKeys(root),
    ]);
    if (records.length === 0) {
      return;
    }
    const plan = planSubagentRestore({ records, policy, tombstonedKeys });
    for (const item of plan.discard) {
      await updateSubagentInit(
        root,
        { threadId: item.record.threadId, agentId: item.record.agentId },
        { status: 'failed' },
      );
    }
    if (plan.resume.length === 0) {
      return;
    }
    let restored = 0;
    for (const record of plan.resume.slice(0, SUBAGENT_RESTORE_MAX_PER_BOOT)) {
      const result = await resumeSubagentFromInit({
        record,
        yunaWinId: readThreadWin(record.threadId),
      });
      if (result.ok) {
        restored += 1;
        continue;
      }
      await updateSubagentInit(
        root,
        { threadId: record.threadId, agentId: record.agentId },
        { status: 'failed' },
      );
      aiLogger.warn(
        `[ide-chat] 子代理冷恢复失败: id=${record.agentId} reason=${result.error ?? 'unknown'}`,
      );
    }
    aiLogger.info(
      `[ide-chat] 子代理冷恢复: policy=${policy} restored=${restored}/${plan.resume.length}`,
    );
  } catch (err) {
    aiLogger.warn(
      `[ide-chat] 子代理冷恢复失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

void restoreSubagentsFromDisk();

/**
 * 消息等待队列编排（主进程权威）：齐活判定 + 出队派发 + 事件推送。
 * 队列数据落快照 pendingQueues，纯逻辑在 ideChatQueue.ts。
 */

/** 回合中止时队列处置策略：flush=全量回填输入框；keep-head=保留队列、结算后续发队首 */
type QueueAbortPolicy = 'flush' | 'keep-head';

/** 每线程待生效的中止策略（终止并发送置 keep-head；onSettled 消费后立即清除） */
const queueAbortPolicyByThread = new Map<string, QueueAbortPolicy>();

/** 正在执行压缩的线程集合（压缩期间暂停队列出队，防与历史改写交错） */
const compactionInProgressByThread = new Set<string>();

/**
 * 判定线程是否有会阻塞主队列/续跑的活跃子 Agent 任务。
 * 驻留等待下一批输入的 keepAlive worker（workpool 空闲 worker）不计入，
 * 否则批量任务结束后主线程队列会永久等待子代理排空，manual/steer 消息被饿死。
 */
function hasActiveSubAgentTaskForThread(threadId: string): boolean {
  return listSubAgentSnapshotViews(threadId).some(
    (view) =>
      (view.status === 'running' || view.status === 'waiting_input') &&
      view.parked !== true,
  );
}

/** 判定线程是否有进行中的写回合（ide 轮 / 团队 / 终端 ACP；并发写 thread/JSONL 的统一守卫） */
function isThreadBusyIncludingAcp(threadId: string): boolean {
  return isIdeChatRunning(threadId) || isTeamSessionRunning(threadId) || isTerminalAcpTurnActive(threadId);
}

/** 等待线程当前写回合收敛（手动 /compact 中止后使用；超时返回 false） */
async function waitForThreadTurnIdle(
  threadId: string,
  timeoutMs = 30_000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (isThreadBusyIncludingAcp(threadId)) {
    if (Date.now() >= deadline) {
      return false;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return true;
}

/** 判定线程是否完全空闲（最严齐活：出队唯一放行条件；默认拒绝） */
function isThreadFullyIdle(threadId: string): boolean {
  // info 压缩改写期间暂停队列出队，压缩完成后统一唤醒
  if (compactionInProgressByThread.has(threadId)) {
    return false;
  }
  // info 对话轮 / 团队会话 / 终端 ACP 会话运行中
  if (isThreadBusyIncludingAcp(threadId)) {
    return false;
  }
  // info 运行中后台任务未结算
  if (hasRunningAsyncJobsForThread(threadId)) {
    return false;
  }
  // info 待派发后续轮（含 steer）或在途派发泵：后续轮须先于用户队列出队
  if (hasPendingFollowUps(threadId)) {
    return false;
  }
  // info 活跃子 Agent 任务
  if (hasActiveSubAgentTaskForThread(threadId)) {
    return false;
  }
  // info 挂起交互门（活 waiter + 快照恢复态门）：等用户响应期间不出队
  const snapshot = readSnapshot();
  const gates = mergePendingInteractionSources(
    listPendingInteractionsForThread(threadId),
    snapshot.pendingInteractions[threadId] ?? [],
  );
  if (gates.length > 0) {
    return false;
  }
  // info 会话快照条目仍处运行 / 待输入态
  const sessionStatus = snapshot.agentSessions[threadId]?.status;
  if (sessionStatus === 'running' || sessionStatus === 'waiting_input') {
    return false;
  }
  return true;
}

/**
 * 「用户显式点击终止并发送」后仍挡着出队的**持久**阻塞源（如子 Agent 任务 / 挂起交互门 /
 * 会话快照运行态）。瞬态阻塞源（后台任务、后续轮派发泵）已由该次点击的联动清理收口，不再报。
 * 返回 null 表示可持续出队。
 */
function describePersistentDrainBlocker(threadId: string): string | null {
  if (isThreadBusyIncludingAcp(threadId)) {
    return 'turn';
  }
  if (hasActiveSubAgentTaskForThread(threadId)) {
    return 'sub-agent';
  }
  const snapshot = readSnapshot();
  const gates = mergePendingInteractionSources(
    listPendingInteractionsForThread(threadId),
    snapshot.pendingInteractions[threadId] ?? [],
  );
  if (gates.length > 0) {
    return 'gate';
  }
  const sessionStatus = snapshot.agentSessions[threadId]?.status;
  if (sessionStatus === 'running' || sessionStatus === 'waiting_input') {
    return 'session';
  }
  return null;
}

/** 推送线程队列全量快照事件（入队 / 出队 / 失败变更后） */
function pushQueueUpdate(yunaWinId: string, threadId: string): void {
  const snapshot = readSnapshot();
  const queue = snapshot.pendingQueues[threadId] ?? [];
  pushIdeChatEvent(yunaWinId, {
    type: 'queue_update',
    threadId,
    queue,
    paused: snapshot.pausedQueueThreads?.[threadId] === true,
    // info 窄化写入：队首已被 agent 消费的条数（渲染层据此禁用撤回）
    liveSteered: countLiveSteered(queue),
  });
}

/**
 * 触发出队：延迟一拍避让 onSettled 同步摘除 runningTurns 的时序；
 * 若仍处「运行态未摘除」（记忆抽取等异步收尾可能延迟 finally 摘除）则有限次重试，防队首滞留。
 */
function scheduleQueueDrain(threadId: string, attempt = 0): void {
  setTimeout(() => {
    const queue = readSnapshot().pendingQueues[threadId];
    if (!queue || queue.length === 0 || queue[0].status === 'dispatching') {
      return;
    }
    if (readSnapshot().pausedQueueThreads?.[threadId] === true) {
      return;
    }
    if (isThreadFullyIdle(threadId)) {
      attemptDrain(threadId);
      return;
    }
    // info 仅对「运行态尚未摘除」重试：其余阻塞源（后台任务/后续轮/子 Agent/门）均有各自触发
    if (attempt < 20 && isThreadBusyIncludingAcp(threadId)) {
      scheduleQueueDrain(threadId, attempt + 1);
    }
  }, attempt === 0 ? 0 : 250);
}

/** 启动自动排空：快照就绪后对每个有待发队列的线程尝试一次出队 */
function scheduleBootQueueDrain(): void {
  setImmediate(() => {
    // info 先等中断轮恢复/尾部占位完成，避免旧队列抢在恢复前把同一轮重跑
    void ensureSessionHydrated().then(() => {
      for (const threadId of Object.keys(readSnapshot().pendingQueues)) {
        attemptDrain(threadId);
      }
      // info 启动即存在待发队列时拉起兜底看门狗（覆盖重启后阻塞源收敛缺失）
      ensureQueueDrainWatchdog();
    });
  });
}

/** 出队兜底看门狗周期（毫秒） */

/** 出队兜底看门狗定时器（仅在存在待发队列时运行，队列清空即停表） */

/** 停止出队兜底看门狗（无待发队列时调用，避免长期空转） */
function stopQueueDrainWatchdog(): void {
  if (queueDrainWatchdogTimer !== null) {
    clearInterval(queueDrainWatchdogTimer);
    queueDrainWatchdogTimer = null;
  }
}

/**
 * 拉起出队兜底看门狗：周期性扫描待发队列，对队首可派发的线程尝试一次出队。
 * 「各自触发」型阻塞源（后台任务 / 后续轮派发泵 / 子 Agent / 交互门 / 会话态）任一路径漏触发时，
 * 队首会永久滞留；看门狗按固定周期补一次尝试，作为齐活判定的安全网（不绕过 paused 与非齐活判定）。
 */
function ensureQueueDrainWatchdog(): void {
  if (queueDrainWatchdogTimer !== null) {
    return;
  }
  queueDrainWatchdogTimer = setInterval(() => {
    const threadIds = selectThreadsWithDrainableHead(readSnapshot().pendingQueues);
    if (threadIds.length === 0) {
      stopQueueDrainWatchdog();
      return;
    }
    for (const threadId of threadIds) {
      attemptDrain(threadId);
    }
  }, QUEUE_DRAIN_WATCHDOG_MS);
  // info 兜底定时器不阻止进程退出（Electron 主进程生命周期与测试退出语义）
  queueDrainWatchdogTimer.unref?.();
}

/** 队首派发遭遇 chat-in-flight 的线程级重试计数 */
/** chat-in-flight 延迟重试上限与间隔（有限次后交兜底看门狗继续） */

/** 安排一次 chat-in-flight 后的延迟重试：队首保持 queued，不丢项 */
function scheduleQueueDrainAfterInflight(threadId: string): void {
  const attempt = (queueInflightRetriesByThread.get(threadId) ?? 0) + 1;
  if (attempt > QUEUE_INFLIGHT_RETRY_MAX) {
    queueInflightRetriesByThread.delete(threadId);
    ensureQueueDrainWatchdog();
    return;
  }
  queueInflightRetriesByThread.set(threadId, attempt);
  const timer = setTimeout(() => {
    attemptDrain(threadId);
  }, QUEUE_INFLIGHT_RETRY_MS);
  timer.unref?.();
}

/** 队列出队判定：该条目是否会开启真实模型轮（本地命令不产生流，推送重挂事件会留下永久等待态） */
function queuedEntryStartsModelTurn(text: string): boolean {
  if (isGoalCommandText(text)) {
    return false;
  }
  const builtin = resolveBuiltinSlashCommand(text);
  if (!builtin) {
    return true;
  }
  switch (builtin.name) {
    // info 审查与引导目标以隐藏模型文本承载一轮，需渲染层重挂流式路由
    case 'review':
    case 'guided-goal':
      return true;
    // info 无参时本地回显，带参时落回模型轮
    case 'context':
    case 'share':
    case 'speak':
    case 'debugbundle':
      return builtin.args.length > 0;
    case 'export':
      return parseExportCommand(text) === null;
    // info 主进程本地执行命令（结果经命令结果通道回写，不产生流）
    case 'compact':
    case 'dirs':
    case 'transcribe':
    case 'rewind':
    case 'btw':
    case 'pause':
    case 'resume':
    case 'loop':
    case 'cleanse':
      return false;
    default:
      return true;
  }
}

/**
 * 尝试派发队首队列项（单一幂等入口）：
 * 空 / 暂停 / 队首 dispatching / 非齐活即早退；同步置盾 → startChatSend；
 * 成功移除队首并推 queue_update；chat-in-flight 保留队首重试；其余失败移除并推 queue_item_failed。
 */
function attemptDrain(threadId: string): void {
  if (!threadId) {
    return;
  }
  const snapshot = readSnapshot();
  if (interruptedBootThreads.has(threadId)) {
    // info 已恢复为中断失败轮，禁止再自动排空旧队列
    delete snapshot.pendingQueues[threadId];
    return;
  }
  if (snapshot.pausedQueueThreads?.[threadId] === true) {
    return;
  }
  const queue = snapshot.pendingQueues[threadId] ?? [];
  const head = queue[0];
  if (!head || head.status === 'dispatching') {
    return;
  }
  if (!isThreadFullyIdle(threadId)) {
    return;
  }
  // info 同步置盾：单线程事件循环下并发触发第二次进入即早退
  head.status = 'dispatching';
  writeSnapshot(snapshot);
  const winId = readThreadWin(threadId);
  pushQueueUpdate(winId, threadId);
  const drainPayload: Record<string, unknown> = {
    threadId,
    text: head.text,
    ...(head.parts ? { parts: head.parts } : {}),
    ...(head.mode ? { mode: head.mode } : {}),
    ...(head.modelId ? { modelId: head.modelId } : {}),
    ...(head.planExecute ? { planExecute: head.planExecute } : {}),
    ...(head.knowledgeBaseIds ? { knowledgeBaseIds: head.knowledgeBaseIds } : {}),
    ...(head.knowledgeItemIds ? { knowledgeItemIds: head.knowledgeItemIds } : {}),
    // info 出队保留按轮联网开关（缺失时不附加，维持既有工具面）
    ...(head.webSearch !== undefined ? { webSearch: head.webSearch } : {}),
    ...(head.dshRequestId ? { dshRequestId: head.dshRequestId } : {}),
    // info 队列项信封字段随出队重建透传（startChatSend 统一复核，非法即派发失败回填）
    ...readFeatureEnvelopeFields(head),
  };
  // info 队列出队保留团队路由：mode=team 的排队消息不能被降级为普通单代理轮；
  // info /review 例外：审查命令在各模式统一走主进程审查
  const queuedReview = resolveBuiltinSlashCommand(head.text);
  const result =
    head.mode === 'team' && queuedReview?.name !== 'review'
      ? startChatSendForTeam(winId, drainPayload)
      : startChatSend(winId, drainPayload);
  // info 自动派发由主进程直接开启新轮，未经渲染层发送路径：需显式通知渲染层重挂
  // info in-flight 路由，否则该轮全部流式事件会被渲染层门控丢弃（消息落库但界面不可见）；
  // info 本地命令（/loop stop 等）不产生流，通知会让等待态永久悬挂，按条目类型区分
  if (result.ok && queuedEntryStartsModelTurn(head.text)) {
    pushIdeChatEvent(winId, { type: 'queue_dispatched', threadId });
  }
  const next = readSnapshot();
  const list = next.pendingQueues[threadId] ?? [];
  const remaining = list.filter((entry) => entry.id !== head.id);
  if (result.ok) {
    // info 派发成功：重置 chat-in-flight 重试计数
    queueInflightRetriesByThread.delete(threadId);
    if (remaining.length > 0) {
      next.pendingQueues[threadId] = remaining;
    } else {
      delete next.pendingQueues[threadId];
    }
    writeSnapshot(next);
    pushQueueUpdate(winId, threadId);
    return;
  }
  // info 派发遭遇 chat-in-flight（判定与派发之间线程被占用）：队首恢复 queued 并保留原位，
  // info 延迟重试；不得移出队列或推 queue_item_failed，否则用户消息直接消失
  if (result.error === 'chat-in-flight') {
    const current = list.find((entry) => entry.id === head.id);
    if (current) {
      current.status = 'queued';
    } else {
      head.status = 'queued';
      list.unshift(head);
    }
    next.pendingQueues[threadId] = list;
    writeSnapshot(next);
    pushQueueUpdate(winId, threadId);
    scheduleQueueDrainAfterInflight(threadId);
    return;
  }
  // info 派发失败：移出队首并推失败事件（渲染层回填 + toast，防丢内容）
  const failed = list.find((entry) => entry.id === head.id) ?? head;
  if (remaining.length > 0) {
    next.pendingQueues[threadId] = remaining;
  } else {
    delete next.pendingQueues[threadId];
  }
  writeSnapshot(next);
  pushQueueUpdate(winId, threadId);
  pushIdeChatEvent(winId, {
    type: 'queue_item_failed',
    threadId,
    item: failed,
  });
}

/**
 * 普通终止/意外失败：取出全部等待项（保留 dispatching 盾）→ 清空队列 →
 * 推 queue_flushed 交渲染层合并回输入框（队列在前、当前草稿在后）。
 */
function flushQueueToComposer(threadId: string): void {
  const snapshot = readSnapshot();
  const taken = takeQueued(snapshot.pendingQueues[threadId] ?? []);
  // info 无可回填项时零副作用（不推空事件）
  if (taken.items.length === 0) {
    return;
  }
  if (taken.list.length > 0) {
    snapshot.pendingQueues[threadId] = taken.list;
  } else {
    delete snapshot.pendingQueues[threadId];
  }
  writeSnapshot(snapshot);
  const winId = readThreadWin(threadId);
  pushQueueUpdate(winId, threadId);
  pushIdeChatEvent(winId, {
    type: 'queue_flushed',
    threadId,
    items: taken.items,
  });
}

/** goal 续跑派发重试上限与间隔（轮末 finally 摘除 runningTurns 前 isRunning 仍为真） */
const GOAL_CONTINUATION_RETRY_MAX = 20;
const GOAL_CONTINUATION_RETRY_MS = 50;

/** 线程级 goal 续跑待派发重试定时器（中止/新消息时清除） */
const goalContinuationRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** goal 续跑无进展抑制登记表（仅续跑轮比较活动指纹） */
const goalContinuationProgress = new GoalContinuationProgressRegistry();

/** goal 续跑派发前的线程消息数基线（轮末切片取本轮活动） */
const goalContinuationMessageBaselines = new Map<string, number>();

/** 判断线程是否有后台子代理/异步任务在跑（等待中不派发也不判无进展） */
function hasGoalBackgroundWork(threadId: string): boolean {
  return (
    hasActiveSubAgentTaskForThread(threadId) ||
    hasRunningAsyncJobsForThread(threadId)
  );
}

/**
 * 把本轮落库消息折算为续跑活动指纹输入（assistant 工具块 → toolCall + toolResult 稳定摘要）
 * @param messages 本轮新追加的消息
 */
function toGoalContinuationActivityMessages(
  messages: readonly IdeChatMessage[],
): GoalContinuationActivityMessage[] {
  const out: GoalContinuationActivityMessage[] = [];
  for (const message of messages) {
    if (message.role !== 'assistant') {
      continue;
    }
    const parsed =
      parseAgentAssistantPayload(message.content) ??
      parseAgentAssistantPayloadRepaired(message.content);
    if (!parsed) {
      continue;
    }
    for (const part of parsed.parts) {
      if (part.type !== 'tool') {
        continue;
      }
      out.push({
        role: 'assistant',
        content: [
          { type: 'toolCall', name: part.name, arguments: part.args },
        ],
      });
      out.push({
        role: 'toolResult',
        toolName: part.name,
        content: part.result,
        isError: part.success === false,
      });
    }
  }
  return out;
}

/** 读取 goal 续跑守卫上下文（goal 态 + 运行态 + pending 用户输入/队列 + 无进展抑制） */
function readGoalContinuationContext(threadId: string): {
  state: ReturnType<typeof peekGoalModeStateForThread>;
  isRunning: boolean;
  hasPendingUserInput: boolean;
  suppressNext: boolean;
  waitingForBackgroundWork: boolean;
} {
  const snap = readSnapshot();
  const msgs = snap.messages[threadId] ?? [];
  const last = msgs.at(-1);
  // info pending 判定：快照末条为 user 消息，或用户队列尚有未派发条目
  const hasQueuedUserInput = (snap.pendingQueues[threadId]?.length ?? 0) > 0;
  return {
    state: peekGoalModeStateForThread(threadId),
    isRunning: isIdeChatRunning(threadId),
    hasPendingUserInput:
      hasQueuedUserInput || (!!last && last.role === 'user' && !last.meta?.voiceBrief),
    suppressNext: goalContinuationProgress.isSuppressed(threadId),
    waitingForBackgroundWork: hasGoalBackgroundWork(threadId),
  };
}

/**
 * goal 续跑守卫判定（PAR-53 守卫链）：线程挂 enabled active goal + 非 busy + 无 pending 用户输入
 * @param threadId 线程 id
 */
function evaluateGoalContinuation(threadId: string): boolean {
  return shouldScheduleContinuation(readGoalContinuationContext(threadId));
}

/** 清除线程 goal 续跑重试定时（中止/新用户消息/删除时调用） */
function clearGoalContinuationRetry(threadId: string): void {
  const timer = goalContinuationRetryTimers.get(threadId);
  if (timer !== undefined) {
    clearTimeout(timer);
    goalContinuationRetryTimers.delete(threadId);
  }
}

/** goal 续跑调度器单例（800ms 定时 + 派发前复核；IDE #scheduleGoalContinuation 等价） */
const goalContinuationScheduler = createContinuationScheduler({
  evaluate: evaluateGoalContinuation,
  dispatch: (threadId) => {
    // info 用户中止闸门：中止后即使定时器到点也不得自主开轮（等用户显式继续/发消息）
    if (isAutoResumeFenced(threadId)) {
      return;
    }
    // info 记录本轮起点消息数，轮末据此切片计算活动指纹
    goalContinuationMessageBaselines.set(
      threadId,
      readSnapshot().messages[threadId]?.length ?? 0,
    );
    // info continuation 轮派发：不追加用户消息，注入段经 goalContinuation 标记生效
    const winId = readThreadWin(threadId);
    dispatchTurn(winId, threadId, '', { goalContinuation: true });
  },
});

/**
 * 轮末结算 goal 续跑活动指纹：
 * 续跑轮空或与上轮相同 → 抑制下一轮；非续跑轮（用户消息/后台投递/任务唤醒）重新武装；
 * 等待后台子代理/长任务时保留上轮指纹不抑制
 * @param threadId 线程 id
 * @param isGoalContinuation 本轮是否 goal 续跑
 */
function settleGoalContinuationActivity(
  threadId: string,
  isGoalContinuation: boolean,
): void {
  if (!isGoalContinuation) {
    goalContinuationProgress.reset(threadId);
    return;
  }
  const baseline = goalContinuationMessageBaselines.get(threadId) ?? 0;
  goalContinuationMessageBaselines.delete(threadId);
  const messages = readSnapshot().messages[threadId] ?? [];
  const activity = goalContinuationActivity(
    toGoalContinuationActivityMessages(messages.slice(baseline)),
  );
  goalContinuationProgress.settle(threadId, {
    isContinuationTurn: true,
    activity,
    waitingForBackgroundWork: hasGoalBackgroundWork(threadId),
  });
}

/**
 * 请求一次 goal 续跑调度（onSettled completed 后调用）：
 * 本回调在轮末 finally 摘除 runningTurns 之前执行，此刻 isRunning 仍为真；
 * 先短重试等运行态摘除后再交调度器（800ms 二次复核），有 pending 用户输入则放弃。
 * @param _yunaWinId 窗口 id（派发时按线程反查）
 * @param threadId 线程 id
 */
function scheduleGoalContinuationTurn(
  _yunaWinId: string,
  threadId: string,
): void {
  scheduleGoalContinuationDispatch(threadId, 0);
}

/** goal 续跑派发前复核 + 运行态短重试（其余阻塞源一律放弃） */
function scheduleGoalContinuationDispatch(
  threadId: string,
  attempt: number,
): void {
  // info 用户中止闸门：中止后不再排程自动续跑（用户下一条消息开轮后闸门才解除）
  if (isAutoResumeFenced(threadId)) {
    clearGoalContinuationRetry(threadId);
    return;
  }
  const ctx = readGoalContinuationContext(threadId);
  if (shouldScheduleContinuation(ctx)) {
    clearGoalContinuationRetry(threadId);
    goalContinuationScheduler.schedule(threadId);
    return;
  }
  // info 仅「本轮运行中标志尚未摘除」是轮末瞬态阻塞：短重试；
  // info pending 用户输入 / goal 非 active / 抑制标志一律放弃（不抢用户输入）
  const onlyRunningBlocked =
    ctx.isRunning &&
    !ctx.hasPendingUserInput &&
    !ctx.suppressNext &&
    shouldScheduleContinuation({ ...ctx, isRunning: false });
  if (onlyRunningBlocked && attempt < GOAL_CONTINUATION_RETRY_MAX) {
    const timer = setTimeout(() => {
      goalContinuationRetryTimers.delete(threadId);
      scheduleGoalContinuationDispatch(threadId, attempt + 1);
    }, GOAL_CONTINUATION_RETRY_MS);
    goalContinuationRetryTimers.set(threadId, timer);
  }
}

/** 导出面：goalBoot 装配命令通道 onGoalStarted 首轮派发（/goal start 立即续跑语义） */
export const requestGoalContinuation = (threadId: string): void => {
  // info 宿主显式动作（新建/恢复目标、预算 steer）清除无进展抑制并重新武装
  goalContinuationProgress.reset(threadId);
  goalContinuationScheduler.schedule(threadId);
};

/**
 * 通用续跑已用轮数（用户消息之间；用户发新消息 / 中止即重置）。
 * 续跑轮不计入用户可见轮，仅用于「每用户轮最多自动续跑 N 次」限流。
 */
const continuationRoundByThread = new Map<string, number>();
/** 通用续跑待派发原因 + 待办清单，供 dispatch 时读取（不阻塞异步 judge） */
const pendingContinuationByThread = new Map<
  string,
  {
    reason: ContinuationReason;
    todoItems: string[];
    modelId?: string;
    extraNudge?: string;
    /** 本次续跑是否由意外停 judge 命中（仅该路径占用一次性 nudge 门控） */
    fromUnexpectedStopJudge?: boolean;
  }
>();
/** 长任务跨续跑轮进度状态（用户新消息/中止/线程清理时重置）。 */
const longTaskProgressByThread = new Map<string, LongTaskProgressState>();
/** 意外停 nudge 一次性门控（同一意外停序列只 judge 一次）。 */
const unexpectedStopNudgeByThread = new Map<string, UnexpectedStopNudgeState>();
/** provider 特殊停止（pause_turn / DSML 泄漏）续跑预算状态。 */
const providerStopRecoveryByThread = new Map<string, ProviderStopRecoveryState>();
/** 思考循环已注入纠偏重定向的次数（自愈有界；非循环轮清零）。 */
const thinkingLoopRedirectByThread = new Map<string, number>();

/** 读取线程最近一次用户请求，供意外停 judge 对照任务目标。 */
function readLatestUserRequest(threadId: string): string | undefined {
  const messages = readSnapshot().messages[threadId] ?? [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'user') {
      continue;
    }
    const text = message.content.trim();
    if (text) {
      return text;
    }
  }
  return undefined;
}

/** 读取线程长任务进度状态，不存在时创建。 */
function readLongTaskProgressState(threadId: string): LongTaskProgressState {
  let state = longTaskProgressByThread.get(threadId);
  if (!state) {
    state = createLongTaskProgressState();
    longTaskProgressByThread.set(threadId, state);
  }
  return state;
}

/** 重置线程长任务进度状态。 */
function resetLongTaskProgress(threadId: string): void {
  const state = longTaskProgressByThread.get(threadId);
  if (state) {
    resetLongTaskProgressState(state);
  }
  longTaskProgressByThread.delete(threadId);
}

/** 读取线程意外停 nudge 门控状态，不存在时创建。 */
function readUnexpectedStopNudge(threadId: string): UnexpectedStopNudgeState {
  let state = unexpectedStopNudgeByThread.get(threadId);
  if (!state) {
    state = createUnexpectedStopNudgeState();
    unexpectedStopNudgeByThread.set(threadId, state);
  }
  return state;
}

/** 重置线程意外停 nudge 门控状态。 */
function resetUnexpectedStopNudge(threadId: string): void {
  const state = unexpectedStopNudgeByThread.get(threadId);
  if (state) {
    resetUnexpectedStopNudgeState(state);
  }
  unexpectedStopNudgeByThread.delete(threadId);
}

/** 读取线程 provider 停止恢复状态，不存在时创建。 */
function readProviderStopRecovery(threadId: string): ProviderStopRecoveryState {
  let state = providerStopRecoveryByThread.get(threadId);
  if (!state) {
    state = createProviderStopRecoveryState();
    providerStopRecoveryByThread.set(threadId, state);
  }
  return state;
}

/** 重置线程 provider 停止恢复状态。 */
function resetProviderStopRecovery(threadId: string): void {
  const state = providerStopRecoveryByThread.get(threadId);
  if (state) {
    resetProviderStopRecoveryState(state);
  }
  providerStopRecoveryByThread.delete(threadId);
}

/** 重置当前续跑 saga（计数 / 长任务 / 意外停 nudge / provider 恢复），保留待派发与定时器。 */
function resetContinuationSagaState(threadId: string): void {
  continuationRoundByThread.delete(threadId);
  resetLongTaskProgress(threadId);
  resetUnexpectedStopNudge(threadId);
  resetProviderStopRecovery(threadId);
}

/** 读取线程已累计的有进展轮数（不存在时视为 0，不创建状态）。 */
function peekContinuationProgressRounds(threadId: string): number {
  return longTaskProgressByThread.get(threadId)?.progressRounds ?? 0;
}

/** 解析线程当前的自适应续跑上限（基础额度 + 有进展奖励，受硬上限约束）。 */
function resolveThreadContinuationMaxRounds(threadId: string): number {
  return resolveAdaptiveContinuationMaxRounds({
    baseMaxRounds: readAutoContinuationSettings().maxRounds,
    progressRounds: peekContinuationProgressRounds(threadId),
  });
}

/**
 * 解析长任务熔断时可用的备用模型。
 * 仅当配置了全局回退链且 fallbackOn 允许非 usage-limit 失败时返回候选。
 */
function resolveLongTaskFallbackModelId(threadId: string, state: LongTaskProgressState): string | undefined {
  const fallbackSettings = readIdeRetryFallbackSettings();
  if (!retryFallbackAdmits(fallbackSettings.fallbackOn, false)) {
    return undefined;
  }
  const chain = resolveFallbackChain({
    chains: {},
    globalChain: fallbackSettings.globalChain,
  });
  if (chain.length === 0) {
    return undefined;
  }
  const currentModelId = readIdeThreadModelOverride(threadId) || undefined;
  return pickFallbackModel(
    orderFallbackCandidates(chain, currentModelId),
    state.attemptedModelIds,
  );
}

/** 读取线程当前未完成 todo 内容（pending/in_progress；无则空数组） */
function readUnfinishedTodoItems(threadId: string): string[] {
  return getTodos(threadId)
    .filter((todo) => todo.status !== 'completed')
    .map((todo) => todo.content);
}

/**
 * goal 模式是否占位自动续跑（active=目标推进中；budget-limited=预算耗尽：
 * 通用续跑同样必须让位，否则会在预算耗尽后静默烧 token；两者均只允许 goal 续跑路径/用户主动轮）
 */
function isGoalContinuationActive(threadId: string): boolean {
  const state = peekGoalModeStateForThread(threadId);
  return (
    !!state &&
    state.enabled &&
    (state.goal.status === 'active' || state.goal.status === 'budget-limited')
  );
}

/** 收集线程齐活标志（通用续跑守卫输入；与 isThreadFullyIdle 同口径，逐项透出便于纯核判定） */
function readContinuationChannelFlags(
  threadId: string,
  options: { ignoreTrailingUserMessage?: boolean } = {},
): {
  isRunning: boolean;
  hasPendingUserInput: boolean;
  hasRunningAsyncJobs: boolean;
  hasPendingFollowUps: boolean;
  hasActiveSubagent: boolean;
  hasPendingGate: boolean;
} {
  const snap = readSnapshot();
  const msgs = snap.messages[threadId] ?? [];
  const last = msgs.at(-1);
  // info pending 用户输入：快照末条为 user 消息，或用户队列尚有未派发条目（0ms 续跑下防抢在队列出队前）
  const hasQueuedUserInput = (snap.pendingQueues[threadId]?.length ?? 0) > 0;
  // info 已定案续跑派发时，末条 user 是刚刚被回答的请求（空停轮已丢弃），不视为新 pending 输入；
  // info 新用户消息会经非续跑 dispatch 重置 pending，队列条目仍由 hasQueuedUserInput 阻断
  const hasTrailingUserMessage =
    options.ignoreTrailingUserMessage !== true &&
    !!last &&
    last.role === 'user' &&
    !last.meta?.voiceBrief;
  const gates = mergePendingInteractionSources(
    listPendingInteractionsForThread(threadId),
    snap.pendingInteractions[threadId] ?? [],
  );
  return {
    isRunning: isThreadBusyIncludingAcp(threadId),
    hasPendingUserInput: hasQueuedUserInput || hasTrailingUserMessage,
    hasRunningAsyncJobs: hasRunningAsyncJobsForThread(threadId),
    hasPendingFollowUps: hasPendingFollowUps(threadId),
    hasActiveSubagent: hasActiveSubAgentTaskForThread(threadId),
    hasPendingGate: gates.length > 0,
  };
}

/** 构建通用续跑守卫上下文（设置 + 齐活 + 已续轮次 + 本轮完成信号） */
function buildContinuationContext(
  threadId: string,
  completion: {
    completion: ReturnType<typeof classifyTurnCompletion>;
    stepExhausted: boolean;
    hasUnfinishedTodo: boolean;
    hasInlineEditPayload: boolean;
    unexpectedStop: boolean | undefined;
    transportTruncated?: boolean;
    rawFinishReason?: string;
    /** 本轮会话模式（计划模式轮末决策判定） */
    mode?: string;
    /** 本轮实际工具名（计划模式是否已提交/提问） */
    toolNames?: readonly string[];
  },
  options: { ignoreTrailingUserMessage?: boolean } = {},
): ContinuationGuardContext {
  const settings = readAutoContinuationSettings();
  return {
    enabled: settings.enabled,
    goalActive: isGoalContinuationActive(threadId),
    ...readContinuationChannelFlags(threadId, options),
    round: continuationRoundByThread.get(threadId) ?? 0,
    maxRounds: resolveThreadContinuationMaxRounds(threadId),
    completion: completion.completion,
    stepExhausted: completion.stepExhausted,
    hasUnfinishedTodo: completion.hasUnfinishedTodo,
    hasInlineEditPayload: completion.hasInlineEditPayload,
    unexpectedStop: completion.unexpectedStop,
    transportTruncated: completion.transportTruncated,
    rawFinishReason: completion.rawFinishReason,
    planAwaitingDecision: isPlanAwaitingDecision({
      ...(completion.mode !== undefined ? { mode: completion.mode } : {}),
      ...(completion.toolNames !== undefined ? { toolNames: completion.toolNames } : {}),
    }),
  };
}

/** 通用续跑派发重试上限与间隔（轮末 finally 摘除 runningTurns 前会短暂 running=true，短重试至齐活） */
const CONTINUATION_RETRY_MAX = 20;
const CONTINUATION_RETRY_MS = 50;
/** 线程级通用续跑待派发定时器（重置/中止时清除） */
const continuationRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();

/** 派发一次通用续跑轮（调用方已确认通道开放） */
function dispatchGenericContinuation(threadId: string): void {
  const pending = pendingContinuationByThread.get(threadId);
  pendingContinuationByThread.delete(threadId);
  if (!pending) {
    return;
  }
  const maxRounds = resolveThreadContinuationMaxRounds(threadId);
  const round = (continuationRoundByThread.get(threadId) ?? 0) + 1;
  continuationRoundByThread.set(threadId, round);
  // info 仅 judge 命中的意外停续跑占用一次性门控；DSML 纠正等其他路径不占用
  if (pending.fromUnexpectedStopJudge === true) {
    markUnexpectedStopNudgeDispatched(readUnexpectedStopNudge(threadId));
  }
  const winId = readThreadWin(threadId);
  // info 渲染层提示：续跑轮次/原因可见（供流内系统提示 + 可停止）
  pushIdeChatEvent(winId, {
    type: 'continuation_scheduled',
    threadId,
    round,
    maxRounds,
    reason: pending.reason,
  });
  // info 续跑轮派发：不追加用户消息，注入段经 continuation 标记生效
  dispatchTurn(winId, threadId, '', {
    continuation: true,
    continuationReason: pending.reason,
    continuationRound: round,
    continuationMaxRounds: maxRounds,
    ...(pending.extraNudge ? { continuationExtraNudge: pending.extraNudge } : {}),
    ...(pending.todoItems.length > 0 ? { continuationTodoItems: pending.todoItems } : {}),
    ...(pending.modelId ? { modelId: pending.modelId } : {}),
  });
}

/**
 * 调度通用续跑派发（轮末 onSettled 调用）：
 * 立即复核通道；若仅因「本轮运行中标志未摘除」未过，则短重试至轮收敛（等价上游 post-prompt task 语义）；
 * 命中其他阻塞源（pending 用户输入/后台任务/子代理/交互门）或达上限则放弃。
 */
function scheduleContinuationDispatch(threadId: string, attempt = 0): void {
  // info 用户中止闸门：中止后通用续跑一律不派发（待派发条目一并丢弃，等用户显式发消息）
  if (isAutoResumeFenced(threadId)) {
    pendingContinuationByThread.delete(threadId);
    resetContinuationSagaState(threadId);
    return;
  }
  const pending = pendingContinuationByThread.get(threadId);
  if (!pending) {
    return;
  }
  // info 派发前复核：通道开放（开关/互斥/齐活/上限）；原因已在调度时定案
  const ctx = buildContinuationContext(
    threadId,
    {
      completion: 'text-stop',
      stepExhausted: false,
      hasUnfinishedTodo: false,
      hasInlineEditPayload: false,
      unexpectedStop: pending.reason === 'unexpected-stop' ? true : undefined,
    },
    // info 已定案续跑：刚被回答的末条 user 不阻断派发（新用户消息会重置 pending / 队列仍阻断）
    { ignoreTrailingUserMessage: true },
  );
  if (isContinuationChannelOpen(ctx)) {
    dispatchGenericContinuation(threadId);
    return;
  }
  // info 仅「运行中」是轮末收敛前的瞬态阻塞：短重试；其余阻塞源放弃
  if (ctx.isRunning && attempt < CONTINUATION_RETRY_MAX) {
    const timer = setTimeout(() => {
      continuationRetryTimers.delete(threadId);
      scheduleContinuationDispatch(threadId, attempt + 1);
    }, CONTINUATION_RETRY_MS);
    continuationRetryTimers.set(threadId, timer);
    return;
  }
  aiLogger.info(
    `[ide-agent] 通用续跑派发放弃: threadId=${threadId}, running=${ctx.isRunning}, pendingUser=${ctx.hasPendingUserInput}, asyncJobs=${ctx.hasRunningAsyncJobs}, followUps=${ctx.hasPendingFollowUps}, subagent=${ctx.hasActiveSubagent}, gate=${ctx.hasPendingGate}, round=${ctx.round}/${ctx.maxRounds}`,
  );
  pendingContinuationByThread.delete(threadId);
}

/** 读取意外停检测模式（agent.unexpectedStopDetection；缺省 mechanical） */
function readUnexpectedStopDetectionMode(): 'none' | 'mechanical' | 'smart' {
  const raw = readAgentSettingsSnapshot().unexpectedStopDetection;
  return raw === 'none' || raw === 'smart' ? raw : 'mechanical';
}

/**
 * 结束边界通用续跑调度（onSettled completed 后调用，异步）：
 * 1. 前置：开关开启、非 Goal active、未达上限；
 * 2. 判定「疑似未完」原因（空停/预算/judge 意外停/未完成待办）——**不含齐活检查**：
 *    本回调在轮末 finally（摘除 runningTurns）之前执行，此刻 isRunning 仍为真，齐活留待派发前复核；
 * 3. 命中则记录原因并调度（0ms 后由调度器在轮已收敛时复核齐活并派发续跑轮）。
 * 与 Goal active 互斥（goalActive 时提前放弃，走 goal 续跑路径）。
 * @param threadId 线程 id
 * @param signal 结束边界富信号
 */
async function scheduleGenericContinuationTurn(
  threadId: string,
  signal: TurnCompletionSignal,
): Promise<void> {
  // info 用户中止闸门：中止后不再判定/排程任何通用续跑
  if (isAutoResumeFenced(threadId)) {
    resetContinuationSagaState(threadId);
    return;
  }
  const settings = readAutoContinuationSettings();
  const round = continuationRoundByThread.get(threadId) ?? 0;
  // info 自适应预算：基础额度 + 有进展轮次奖励，连续无进展仍由长任务熔断负责
  const maxRounds = resolveAdaptiveContinuationMaxRounds({
    baseMaxRounds: settings.maxRounds,
    progressRounds: peekContinuationProgressRounds(threadId),
  });
  if (!settings.enabled || isGoalContinuationActive(threadId) || round >= maxRounds) {
    return;
  }
  // info 轮内压缩死路停驻：本轮已无法腾出空间，继续续跑只会重发超限上下文——直接阻断
  if (signal.midTurnDeadEnd) {
    resetContinuationSagaState(threadId);
    aiLogger.warn(
      `[ide-agent] 通用续跑阻断（轮内压缩死路）: threadId=${threadId}，本轮已沿用裁剪内容推进，不再自动续跑`,
    );
    return;
  }
  // info 轮末循环护栏：思考重复优先注入一次纠偏重定向让模型自愈；流 stall 交给长任务治理，以便先尝试切模型
  const thinkingLoopDetected = signal.thinkingLoopDetected ?? false;
  // info 非思考循环轮清零重定向计数（新一轮循环重新计数）
  if (!thinkingLoopDetected) {
    thinkingLoopRedirectByThread.delete(threadId);
  }
  const loopGuard = evaluateLoopGuard({
    stallCount: 0,
    thinkingLoopDetected,
  });
  if (loopGuard.terminateContinuation) {
    // info 思考循环：先注入一次纠偏重定向（有界），让模型换动作；超出次数才终止
    if (loopGuard.noticeKey === 'thinking-loop') {
      const redirectAttempts = thinkingLoopRedirectByThread.get(threadId) ?? 0;
      if (shouldRedirectThinkingLoop(thinkingLoopDetected, redirectAttempts)) {
        thinkingLoopRedirectByThread.set(threadId, redirectAttempts + 1);
        aiLogger.warn(
          `[ide-agent] 思考循环注入纠偏重定向: threadId=${threadId}, attempt=${redirectAttempts + 1}`,
        );
        pendingContinuationByThread.set(threadId, {
          reason: 'unexpected-stop',
          todoItems: readUnfinishedTodoItems(threadId),
          extraNudge: THINKING_LOOP_REDIRECT_NUDGE,
        });
        scheduleContinuationDispatch(threadId);
        return;
      }
    }
    thinkingLoopRedirectByThread.delete(threadId);
    resetContinuationSagaState(threadId);
    pushIdeChatEvent(readThreadWin(threadId), {
      type: 'error',
      threadId,
      message: '本轮检测到思考内容重复，已停止自动续跑，避免原地空转。',
      errorCode: 'LONG_TASK_STOPPED',
      attribution: 'long-task',
    });
    aiLogger.warn(
      `[ide-agent] 通用续跑阻断（循环护栏）: threadId=${threadId}, notice=${loopGuard.noticeKey ?? 'unknown'}, stalls=${signal.stallCount ?? 0}`,
    );
    return;
  }
  const completion = classifyTurnCompletion(signal);
  const stepExhausted = signal.finishReason === 'tool-calls';
  const todoItems = readUnfinishedTodoItems(threadId);
  const hasUnfinishedTodo = todoItems.length > 0;
  // info 等待用户答复判定：末轮正文在向用户提问/等确认时不得自动续跑
  // info （否则模型自问自答形成空转：上轮问「需要我继续吗」、下轮自答「好的」再问下一句）
  if (isAwaitingUserAnswer(signal.assistantText)) {
    resetContinuationSagaState(threadId);
    aiLogger.info(
      `[ide-agent] 通用续跑跳过（等待用户答复）: threadId=${threadId}, completion=${completion}`,
    );
    return;
  }
  // info 意外停一次性门控：已派发 nudge 后的可见文本视为模型最终答复，不再重复 judge
  const shouldJudge = shouldJudgeUnexpectedStop(readUnexpectedStopNudge(threadId), {
    completion,
    hadToolCalls: signal.hadToolCalls,
  });
  // info provider 特殊停止恢复：pause_turn 独立上限，DSML 泄漏最多纠正两次
  const providerDecision = observeProviderStop(readProviderStopRecovery(threadId), {
    rawFinishReason: signal.rawFinishReason,
    hadToolCalls: signal.hadToolCalls,
    assistantText: signal.assistantText,
  });
  if (providerDecision.action === 'stop') {
    resetContinuationSagaState(threadId);
    pushIdeChatEvent(readThreadWin(threadId), {
      type: 'error',
      threadId,
      message: providerDecision.message,
      errorCode: 'LONG_TASK_STOPPED',
      attribution: 'long-task',
    });
    aiLogger.warn(
      `[ide-agent] provider 停止恢复熔断: threadId=${threadId}, reason=${providerDecision.reason}, round=${round}`,
    );
    return;
  }
  // info 正文内联 edit 载荷检测：模型把 `*** Edit File…` 载荷当正文写出而非调用 edit 工具时，
  // info 命中专用续跑原因（高优先机器信号），以定向 nudge 促使改用 edit 工具
  const hasInlineEditPayload =
    completion === 'text-stop' &&
    extractInlineSloppyEditPayloads(signal.assistantText).length > 0;
  // info 先按机器可判定信号取原因（不含齐活门；齐活由调度器派发前复核）
  const baseCtx = buildContinuationContext(threadId, {
    completion,
    stepExhausted,
    hasUnfinishedTodo,
    hasInlineEditPayload,
    unexpectedStop: undefined,
    transportTruncated: signal.transportTruncated === true,
    rawFinishReason: signal.rawFinishReason,
    ...(signal.mode ? { mode: signal.mode } : {}),
    ...(signal.toolNames ? { toolNames: signal.toolNames } : {}),
  });
  let reason = resolveContinuationReason(baseCtx);
  let extraNudge: string | undefined;
  let fromUnexpectedStopJudge = false;
  // info DSML 标记泄漏：不降级更高优先级的机器信号，仅在无原因或已有意外停时接管
  if (
    providerDecision.action === 'continue' &&
    providerDecision.reason === 'dsml-leak' &&
    (!reason || reason === 'unexpected-stop')
  ) {
    reason = 'unexpected-stop';
    extraNudge = providerDecision.nudge;
  }
  // info text-stop 且无其他机器信号：按意外停检测模式判定「声称要做却停住」
  // info none 关闭 / mechanical（缺省）用确定性承诺检测 / smart 用 judge 分类（无 judge 时回落确定性检测）
  const unexpectedStopMode = readUnexpectedStopDetectionMode();
  if (
    !reason &&
    shouldJudge &&
    unexpectedStopMode !== 'none' &&
    completion === 'text-stop' &&
    !stepExhausted &&
    !hasUnfinishedTodo &&
    signal.assistantText.trim()
  ) {
    const judgeConfig =
      unexpectedStopMode === 'smart'
        ? resolveIdeAuxiliaryModelConfig('judge', threadId)
        : undefined;
    const userRequest = readLatestUserRequest(threadId);
    if (judgeConfig) {
      // info 续跑判官接入成本门：与主轮共享会话累计器，超预算时跳过模型调用（不触发续跑）
      const judgePricing = resolveCostGatePricing();
      const judgeCostGate = createThreadJudgeCostGate({
        threadId,
        budgets: resolveCostGateBudgets(),
        pricing: judgePricing.pricing,
        ctx: judgePricing.ctx,
        store: costGateStore,
      });
      const verdict = await runUnexpectedStopJudge({
        modelConfig: judgeConfig,
        message: signal.assistantText,
        ...(userRequest ? { request: userRequest } : {}),
        costGate: judgeCostGate,
        onCostGate: (event) => {
          if (event.action === 'refused') {
            // info 观测：续跑判定成本门拒付（fail-open 不触发续跑）
            aiLogger.warn(
              `[ide-agent] 续跑判官成本门拦截: thread=${threadId}, candidate=${event.candidateId}, scope=${event.refusal?.scope ?? 'unknown'}`,
            );
          }
        },
      });
      if (verdict === true) {
        reason = 'unexpected-stop';
        fromUnexpectedStopJudge = true;
      }
    } else if (detectContinuationPromise(signal.assistantText)) {
      // info mechanical 或 smart 无 judge 时的确定性兜底：文本以承诺继续收尾则续跑一次（shouldJudge 一次性门控 + 轮次上限）
      reason = 'unexpected-stop';
      fromUnexpectedStopJudge = true;
      aiLogger.info(`[ide-agent] 意外停确定性兜底命中: threadId=${threadId}`);
    }
  }
  if (!reason) {
    // info 连续语义：本轮非「疑似未完」正常收尾即清零续跑计数（仅计连续的空停/意外停/预算/待办）
    resetContinuationSagaState(threadId);
    aiLogger.info(
      `[ide-agent] 通用续跑未命中: threadId=${threadId}, completion=${completion}, stepExhausted=${stepExhausted}, hasUnfinishedTodo=${hasUnfinishedTodo}`,
    );
    return;
  }
  // info 长任务治理：连续无进展/空停/流 stall 时先切备用模型，仍失败则停止自动续跑
  const progressState = readLongTaskProgressState(threadId);
  const currentModelId = readIdeThreadModelOverride(threadId) || undefined;
  const fallbackModelId = resolveLongTaskFallbackModelId(threadId, progressState);
  const longTaskDecision = observeLongTaskRound(
    progressState,
    {
      completion,
      hadToolCalls: signal.hadToolCalls,
      toolCallCount: signal.toolCallCount ?? 0,
      ...(signal.toolCallSignature ? { toolCallSignature: signal.toolCallSignature } : {}),
      ...(signal.blockingWaitCount !== undefined
        ? { blockingWaitCount: signal.blockingWaitCount }
        : {}),
      assistantText: signal.assistantText,
      ...(signal.finishReason ? { finishReason: signal.finishReason } : {}),
      stallCount: signal.stallCount ?? 0,
      isPausedTurn: reason === 'paused-turn',
    },
    {
      ...(currentModelId ? { currentModelId } : {}),
      ...(fallbackModelId ? { fallbackModelId } : {}),
    },
  );
  if (longTaskDecision.action === 'stop') {
    resetContinuationSagaState(threadId);
    pushIdeChatEvent(readThreadWin(threadId), {
      type: 'error',
      threadId,
      message: longTaskDecision.message,
      errorCode: 'LONG_TASK_STOPPED',
      attribution: 'long-task',
    });
    aiLogger.warn(
      `[ide-agent] 长任务熔断: threadId=${threadId}, reason=${longTaskDecision.reason}, round=${round}`,
    );
    return;
  }
  if (longTaskDecision.action === 'fallback') {
    aiLogger.warn(
      `[ide-agent] 长任务切换备用模型: threadId=${threadId}, reason=${longTaskDecision.reason}, to=${longTaskDecision.modelId}, round=${round}`,
    );
    pushIdeChatEvent(readThreadWin(threadId), {
      type: 'model_fallback',
      threadId,
      ...(currentModelId ? { fromModelId: currentModelId } : {}),
      toModelId: longTaskDecision.modelId,
      attempt: progressState.attemptedModelIds.length,
      reason: longTaskDecision.reason,
      // info 长任务切换属于 agent 循环主动停轮，不是请求失败
      fallback: buildModelFallbackCause({
        from: currentModelId || '<default>',
        trigger: 'agent-loop',
        reason: longTaskDecision.reason,
      }),
    });
    persistModelFallbackEntry(threadId, {
      from: currentModelId || '<default>',
      to: longTaskDecision.modelId,
      trigger: 'agent-loop',
      reason: longTaskDecision.reason,
    });
    pendingContinuationByThread.set(threadId, {
      reason,
      todoItems,
      modelId: longTaskDecision.modelId,
      ...(extraNudge ? { extraNudge } : {}),
      ...(fromUnexpectedStopJudge ? { fromUnexpectedStopJudge: true } : {}),
    });
    scheduleContinuationDispatch(threadId);
    return;
  }
  aiLogger.info(
    `[ide-agent] 通用续跑命中: threadId=${threadId}, reason=${reason}, round=${round}`,
  );
  pendingContinuationByThread.set(threadId, {
    reason,
    todoItems,
    ...(extraNudge ? { extraNudge } : {}),
    ...(fromUnexpectedStopJudge ? { fromUnexpectedStopJudge: true } : {}),
  });
  scheduleContinuationDispatch(threadId);
}

/** 重置线程通用续跑状态（用户发新消息 / 中止时调用：清计数 + 取消待派发定时） */
function resetGenericContinuation(threadId: string): void {
  resetContinuationSagaState(threadId);
  pendingContinuationByThread.delete(threadId);
  thinkingLoopRedirectByThread.delete(threadId);
  // info 同步取消 goal 续跑待派发（调度器已排程的 800ms 复核定时器必须撤销，
  // info 否则用户中止后定时器仍会派发续跑轮）
  goalContinuationScheduler.cancel(threadId);
  clearGoalContinuationRetry(threadId);
  const timer = continuationRetryTimers.get(threadId);
  if (timer !== undefined) {
    clearTimeout(timer);
    continuationRetryTimers.delete(threadId);
  }
}

/**
 * 丢弃线程末尾空 assistant 轮（空停轮不落库）：无工具调用且无有效正文的末尾 assistant 消息从快照移除。
 * 空轮无产出价值，续跑前先丢弃以防污染历史与计量；仅末尾确为空轮时生效，非空轮（含文本/工具）不动。
 */
function dropTrailingEmptyAssistantTurn(threadId: string): void {
  const next = readSnapshot();
  const msgs = next.messages[threadId] ?? [];
  const last = msgs.at(-1);
  if (!last || last.role !== 'assistant') {
    return;
  }
  const parsed =
    parseAgentAssistantPayload(last.content) ?? parseAgentAssistantPayloadRepaired(last.content);
  const hasTool = !!parsed?.parts.some((part) => part.type === 'tool');
  const hasText = !!parsed?.parts.some(
    (part) => part.type === 'text' && part.text.trim().length > 0,
  );
  if (hasTool || hasText) {
    return;
  }
  const removedId = last.id;
  msgs.pop();
  next.messages[threadId] = msgs;
  writeSnapshot(next);
  // info 空轮已落盘时追加空摘要 branch 折叠，锚定空轮之前 entry，重载后不再恢复该空轮
  if (removedId) {
    persistTrailingTurnDiscard(threadId, [removedId]);
  }
}

/** 记录待补偿丢弃轮（合并去重；仅标记变化时落快照，避免重复写入） */
function markPendingTurnDiscards(threadId: string, messageIds: readonly string[]): void {
  if (messageIds.length === 0) {
    return;
  }
  const snapshot = readSnapshot();
  const current = snapshot.pendingTurnDiscards?.[threadId] ?? [];
  const merged = [...new Set([...current, ...messageIds])];
  if (merged.length === current.length) {
    return;
  }
  snapshot.pendingTurnDiscards = {
    ...(snapshot.pendingTurnDiscards ?? {}),
    [threadId]: merged,
  };
  writeSnapshot(snapshot);
}

/** 清除线程待补偿标记（折叠成功或对应 entry 已不存在） */
function clearPendingTurnDiscards(threadId: string): void {
  const snapshot = readSnapshot();
  if (!snapshot.pendingTurnDiscards?.[threadId]) {
    return;
  }
  delete snapshot.pendingTurnDiscards[threadId];
  writeSnapshot(snapshot);
}

/** 读取线程待补偿丢弃轮 id（无标记返回空数组） */
function readPendingTurnDiscards(threadId: string): string[] {
  return readSnapshot().pendingTurnDiscards?.[threadId] ?? [];
}

/** 下次写入前重试待补偿折叠：尾部已可折叠时落盘清理，仍失败则保留标记供加载过滤 */
function retryPendingTurnDiscards(threadId: string): void {
  const ids = readPendingTurnDiscards(threadId);
  if (ids.length === 0) {
    return;
  }
  persistTrailingTurnDiscard(threadId, ids);
}

/**
 * 持久化丢弃末尾连续轮次：
 * JSONL 追加空摘要 branch 折叠，parentId 指向最早被丢弃 entry 之前；派生视图据此截断。
 * 仅当这些 entry 仍以同一顺序位于 JSONL 尾部时执行；其后若已有并发追加，放弃折叠避免误伤。
 */
function persistTrailingTurnDiscard(threadId: string, messageIds: readonly string[]): void {
  if (messageIds.length === 0) {
    return;
  }
  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return;
  }
  // info 先落补偿标记：即使折叠任一步失败/进程退出，重载仍能过滤被丢弃轮
  markPendingTurnDiscards(threadId, messageIds);
  const idSet = new Set(messageIds);
  const file = sessionFilePath({
    root: ctx.root,
    workspaceKey: ctx.meta.workspaceKey,
    threadId,
  });
  void enqueueJsonlWrite(threadId, async () => {
    // info 先前补偿已折叠并清标记：本队列任务无需重复折叠
    if (readPendingTurnDiscards(threadId).length === 0) {
      return;
    }
    const entries = await readSessionEntries(file);
    let firstDroppedIndex = -1;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (
        (entry.kind === 'message' || entry.kind === 'custom_message') &&
        idSet.has(entry.id)
      ) {
        firstDroppedIndex = index;
        break;
      }
    }
    // info 条目已不在 JSONL（从未落盘或已折叠）：补偿完成，清除标记
    if (firstDroppedIndex < 0) {
      clearPendingTurnDiscards(threadId);
      return;
    }
    // info 尾部必须全部是本次丢弃的 entry；混入并发追加或元数据时放弃折叠
    for (let index = firstDroppedIndex; index < entries.length; index += 1) {
      const entry = entries[index];
      const isDropped =
        (entry.kind === 'message' || entry.kind === 'custom_message') &&
        idSet.has(entry.id);
      if (!isDropped) {
        return;
      }
    }
    const target = entries[firstDroppedIndex];
    const result = await appendBranchEntry({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      fromEntryId: target.parentId ?? null,
      summary: '',
    });
    if (result.ok) {
      clearPendingTurnDiscards(threadId);
    }
  });
}

/** 把会话消息投影为续跑判定输入（正文拍平 + 工具调用标记 + 是否参与对话回放） */
function projectResumeTurnMessages(
  messages: readonly IdeChatMessage[],
): ResumeTurnMessage[] {
  return messages.map((message) => {
    // info 结构化助手载荷即使为空 parts 也不得回退原始 JSON 文本，否则空轮会被误判为已回答
    const structured =
      message.role === 'assistant' && isStructuredAssistantMessage(message.content);
    const parsed = structured
      ? parseAgentAssistantPayload(message.content) ??
        parseAgentAssistantPayloadRepaired(message.content)
      : null;
    const hasToolCall = parsed
      ? parsed.parts.some((part) => part.type === 'tool')
      : !structured && message.role === 'assistant' && /<tool_call\s/i.test(message.content);
    let text = structured ? '' : message.content;
    if (parsed) {
      const textParts: string[] = [];
      for (const part of parsed.parts) {
        if (part.type === 'text') {
          textParts.push(part.text);
        }
      }
      text = textParts.join('\n');
    }
    // info 旁注/压缩卡片/后台结果不参与续跑判定，避免把系统通知当作用户 prompt
    const meta = message.meta;
    const conversational =
      meta?.compactCommand !== true &&
      !meta?.compaction &&
      !meta?.asyncJob &&
      !meta?.advisor &&
      !meta?.voiceBrief;
    // info 纯附件提问没有正文，但仍是真实未回答 prompt
    const hasParts = Array.isArray(message.parts) && message.parts.length > 0;
    return { role: message.role, text, hasToolCall, conversational, hasParts };
  });
}

/**
 * 把落库消息折算为失败尾裁剪条目：解析结构化助手载荷取得工具调用 id 与终态。
 * @param message 会话消息
 * @returns 失败尾裁剪条目
 */
function toRetryTurnEntry(message: IdeChatMessage): RetryTurnEntry {
  const parsed =
    message.role === 'assistant'
      ? (parseAgentAssistantPayload(message.content) ??
        parseAgentAssistantPayloadRepaired(message.content))
      : null;
  const toolCalls =
    parsed?.parts
      .filter((part): part is AgentAssistantToolPart => part.type === 'tool')
      .map((part) => ({ toolCallId: part.toolUseId })) ?? [];
  return {
    role: message.role,
    content: message.content,
    ...(message.status ? { status: message.status } : {}),
    ...(message.status ? { stopReason: message.status } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

/**
 * 裁剪模型上下文中的尾部失败轮：失败 assistant 及其合成工具结果不进入 provider 请求，
 * 避免重试/续跑时把中断尾巴当正常历史重放（展示与落库不受影响）。
 * @param messages 待送入模型的历史消息
 * @returns 裁剪后的历史（无失败尾时原样返回）
 */
function pruneTrailingTerminalFailure(
  messages: readonly IdeChatMessage[],
): readonly IdeChatMessage[] {
  // info 快照消息只含 user/assistant，工具结果内嵌于助手结构化载荷：只需判定末条
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'assistant') {
    return messages;
  }
  // info replayTools=false：失败尾连同合成结果删除、清空重放集合（已启动批次不机械重放）
  const plan = buildRetryPlan([toRetryTurnEntry(last)], { replayTools: false });
  return plan.pruned ? messages.slice(0, messages.length - 1) : messages;
}

/**
 * 解析 fork 会话的记忆保留起点：读取会话 header 的 forkedFrom/inheritedThroughEntryId，
 * 在消息视图上定位继承边界。顶层会话/旧 fork/边界失配一律返回 0（保持既有行为）。
 *
 * @param thread 线程记录（取工作区键定位会话文件）
 * @param messages 当前消息视图
 * @returns 抽取源保留起点下标（0=不裁剪）
 */
function resolveForkMemoryRetentionStart(
  thread: IdeChatThread | undefined,
  messages: readonly IdeChatMessage[],
): number {
  if (!thread) {
    return 0;
  }
  const root = sessionStoreRoot();
  if (!root) {
    return 0;
  }
  const file = sessionFilePath({
    root,
    workspaceKey: thread.workspaceRoot ?? 'untitled',
    threadId: thread.id,
  });
  const header = getCachedSessionHeader(file);
  return deriveForkMemoryRetentionStart({
    forkedFrom: header?.forkedFrom,
    inheritedThroughEntryId: header?.inheritedThroughEntryId,
    messageIds: messages.map((message) => message.id),
  });
}

/**
 * 运行一轮对话派发（不追加用户消息，由调用方先行落库）
 */
function dispatchTurn(
  yunaWinId: string,
  threadId: string,
  text: string,
  payload: Record<string, unknown>,
  featureTurn?: FeatureTurnInput,
  latencyCollector?: TurnLatencyCollector,
): IdeChatRpcResp {
  rememberThreadWin(threadId, yunaWinId);
  // info 无头轮次策略快照（渠道注册；未设置时全部缺省，行为完全不变）
  const headlessPolicy = getHeadlessTurnPolicy(threadId);
  // info 非续跑轮（用户发送 / 队列出队 / 后台结果后续轮）重置通用续跑计数并取消待派发定时：
  // info 用户介入即抢占，续跑计数以「用户消息之间」为界
  if (payload.continuation !== true) {
    resetGenericContinuation(threadId);
  }
  const snapshot = readSnapshot();
  const history = snapshot.messages[threadId] ?? [];
  // info 线程来源回填：持久化来源为 Edge 浏览器时同步运行时登记，
  // info 保证 Edge 窗口关闭后的新一轮仍按 Edge 分流（不回落内置浏览器）
  const threadRecord = snapshot.threads.find((thread) => thread.id === threadId);
  if (threadRecord?.originKind === 'edgeBrowser') {
    setThreadSurfaceOrigin(threadId, 'edgeBrowser');
  }
  // info 回合生效模型：显式入参优先，其次会话级模型覆盖；内部派发（续跑/恢复/后台结果）不带入参时不得回落全局默认
  const effectiveTurnModelId =
    asString(payload.modelId).trim() || threadRecord?.modelId?.trim() || undefined;
  // info 智能体身份仅 app 域生效：非 app 域剥离 agent 字段，避免 terminal/browser 激活 Agent 配置
  const agentFeatureActive = featureTurn?.featureType === 'app';
  const featureContext = featureTurn?.featureContext ? { ...featureTurn.featureContext } : undefined;
  if (featureContext && !agentFeatureActive) {
    delete featureContext.agentId;
    delete featureContext.agentType;
  }

  // info 记忆抽取节奏判定：首抽与两次抽取间分别满足消息阈值与工具调用阈值才派发抽取
  // info 工作区根按线程归属解析：切工作区不漂移记忆作用域
  const recordedWorkspaceRoot = resolveThreadWorkspaceRoot(snapshot, threadId, yunaWinId);
  // info 目录缺失/移动：在当前目录恢复（索引一次性重建），首次恢复给出提示
  const workspaceRecovery = recoverThreadWorkspaceRoot({
    threadId,
    workspaceRoot: recordedWorkspaceRoot,
  });
  const workspaceRoot = workspaceRecovery.root;
  if (workspaceRecovery.warning) {
    pushIdeChatEvent(yunaWinId, {
      type: 'agent_ui_hint',
      threadId,
      ok: true,
      message: workspaceRecovery.warning,
    });
  }
  // info 多根参考根：按线程归属身份取（与 workspaceRoot 同口径；否则 editor 窗口下全局身份槽为空导致模型读不到参考项目）
  const referenceRoots = resolveReferenceRoots(
    resolveThreadWorkspaceIdentity(snapshot, threadId, yunaWinId),
    workspaceRoot,
  );
  // info fork 记忆保留起点：父 transcript 视为已消费，仅从锚点之后继续抽取
  const forkMemoryRetentionStart = resolveForkMemoryRetentionStart(threadRecord, history);
  const storedMemoryState = snapshot.memoryState[threadId] ?? {
    hasExtracted: false,
    extractedAt: 0,
    toolCallsSince: 0,
  };
  // info 持久基线落后于 fork 边界时按边界抬升（旧 fork 无边界时保持原基线）
  const memoryState =
    forkMemoryRetentionStart > storedMemoryState.extractedAt
      ? {
          hasExtracted: true,
          extractedAt: forkMemoryRetentionStart,
          toolCallsSince: countToolCallMarkers(
            history.slice(0, forkMemoryRetentionStart),
          ),
        }
      : storedMemoryState;
  const messageCount = history.length;
  const toolCallsTotal = countToolCallMarkers(history);
  const thresholds = readIdeMemoryExtractionThresholds();
  const messageQuotaMet = memoryState.hasExtracted
    ? messageCount - memoryState.extractedAt >= thresholds.between
    : messageCount >= thresholds.beforeFirst;
  // info 纯文本收尾轮兜底：基线后最后一条 assistant
  // 不含工具调用时无视工具阈值触发——对话已自然结束的信号，纯聊天会话不再被工具阈值卡住
  const lastAssistant = [...history].reverse().find((m) => m.role === 'assistant');
  const noToolsLastTurn =
    !!lastAssistant && countToolCallMarkers([lastAssistant]) === 0;
  const toolQuotaMet =
    thresholds.toolCallsBetween <= 0 ||
    toolCallsTotal - (memoryState.toolCallsSince ?? 0) >=
      thresholds.toolCallsBetween ||
    noToolsLastTurn;
  const shouldExtract = !!workspaceRoot && messageQuotaMet && toolQuotaMet;

  // info 本轮会话模式：计划模式/暂停记录与执行参考门禁共用同一解析结果
  const turnMode = parseIdeComposerMode(payload.mode);
  recordPlanModeTransition(threadId, turnMode);
  // info 计划执行载荷透传（仅记录过批准路径/标题时放行，未批准载荷不注入执行参考）
  const rawPlanExecute =
    payload.planExecute && typeof payload.planExecute === 'object'
      ? (payload.planExecute as IdePlanExecutePayload)
      : undefined;
  const planExecute = rawPlanExecute ? gatePlanExecute(threadId, rawPlanExecute) : undefined;
  // info 批准计划落盘工作区 `.yuna/plans/`（既有文件复用；失败不阻断执行）
  if (planExecute) {
    void saveApprovedPlanToWorkspace(workspaceRoot, planExecute).catch((err) => {
      aiLogger.warn(
        `[ide-chat] 计划文件保存失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
    // info 计划从批准转入执行的一次性 local:// 工件迁移：当前计划态与执行态共用
    // info 同一线程根（迁移为无操作）；若后续两态根分离（如计划专用根），此接线点
    // info 自动完成 scratch 工件随迁（幂等：同根/源缺失均为无操作）
    void migrateLocalArtifactsForOptions(
      { sessionId: threadId },
      { sessionId: threadId },
    ).catch((err) => {
      aiLogger.warn(
        `[ide-chat] 计划执行 local:// 工件迁移失败: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  // info creator 向导载荷映射内置角色（skill/rule/subagent 创建向导由渲染层 sending 前收集）
  const builtinRole = resolveCreatorBuiltinRole(payload);

  // info 尾部跨 provider 不可回放的原生压缩按原消息重新展开（摘要是 provider 绑定不透明载荷时不得作为边界）
  const reexpandedHistory = reexpandUnreplayableTrailingCompaction(threadId, history);
  // info 历史转对话条目（assistant 工具标记文本直接作为上下文回放；parts/usage 锚透传供多模态构建与锚定计量；blocks 引用块优先消费）
  const modelContentByMessage = snapshot.modelContentByMessage ?? {};
  // info 本轮模型专用文本（可选）：可见文本仍落库，仅替换末条 user 的模型输入
  const modelText = asString(payload.modelText).trim();
  // info /compact 命令原文只用于展示，不进入模型上下文；语音讨论 Brief 卡片同样不进入模型上下文
  const modelHistoryFull = reexpandedHistory.filter(
    (m) => !m.meta?.compactCommand && !isCompactCommandMessage(m) && !m.meta?.voiceBrief,
  );
  // info 无头渠道历史窗口：仅裁剪本轮送入模型的历史轮次，线程快照落库不变
  const windowedHistory =
    headlessPolicy?.historyRounds === undefined
      ? modelHistoryFull
      : trimHistoryByRounds(modelHistoryFull, headlessPolicy.historyRounds);
  // info 失败尾裁剪：重试/续跑前剔除尾部失败助手与合成结果，仅作用于模型上下文（落库/展示不变）
  const modelHistory = [...pruneTrailingTerminalFailure(windowedHistory)];
  // info 末条 user 消息下标（modelText 只作用于本轮发起消息）
  let lastUserHistoryIndex = -1;
  for (let i = modelHistory.length - 1; i >= 0; i -= 1) {
    if (modelHistory[i].role === 'user') {
      lastUserHistoryIndex = i;
      break;
    }
  }
  const historyItems = modelHistory.map((m, index) => ({
    role: m.role,
    // info 末条用户消息：modelText 存在时模型只看该文本，气泡/标题仍用可见文本
    content:
      index === lastUserHistoryIndex && modelText.length > 0 ? modelText : m.content,
    ...(m.parts ? { parts: m.parts } : {}),
    ...(m.blocks ? { blocks: m.blocks } : {}),
    // info user 消息「模型实际看到的字节」回放源（上一轮落库快照；护前缀缓存）
    ...(m.role === 'user' && modelContentByMessage[m.id]
      ? { modelContent: modelContentByMessage[m.id] }
      : {}),
    ...(m.usage ? { usage: m.usage } : {}),
    // info 原生压缩签名回放源：签名随摘要卡持久化，跨轮按同模型回放
    ...(m.role === 'user' && m.meta?.compaction?.signature
      ? {
          compaction: {
            summary: m.content,
            signature: m.meta.compaction.signature,
            ...(m.meta.compaction.modelId ? { modelId: m.meta.compaction.modelId } : {}),
            ...(m.meta.compaction.toolsRevision
              ? { toolsRevision: m.meta.compaction.toolsRevision }
              : {}),
            ...(m.meta.compaction.line ? { line: m.meta.compaction.line } : {}),
            ...(m.meta.compaction.provider ? { provider: m.meta.compaction.provider } : {}),
            ...(m.meta.compaction.apiProtocol
              ? { apiProtocol: m.meta.compaction.apiProtocol }
              : {}),
          },
        }
      : {}),
  }));

  // info 本轮发起消息判定：是否由后台任务投递发起（末条 user 消息带 asyncJob 旁注）。
  // info 必须在轮次开始时判定并固定：轮内折入（prepareStep / 停止边界）会往历史追加 asyncJob
  // info user 消息，那是「轮中追加的结果」而非本轮的发起消息；若在收尾时回看历史会把
  // info 用户自己那一轮误判为投递轮（用户提问被标成系统通知）。
  const turnStartedByDelivery = isDeliveryTurnMessage(modelHistory);

  // info 轮次 usage 锚捕获（onUsageAnchor 回调写入；onFinish 落库 assistant 消息时挂载）
  let turnUsageAnchor: {
    inputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
  } | null = null;

  // info 记忆抽取基线候选（轮末快照；仅当抽取结算为 success/empty 时写入 memoryState）
  let memoryBaselinePending: {
    extractedAt: number;
    toolCallsSince: number;
  } | null = null;

  // info 轮次开始：登记会话快照 running 条目（agent:getSession 数据源）
  beginAgentSessionEntry(yunaWinId, threadId, text);

  // info 落库门：结构化 parts 非空即入库（纯工具轮无文本也保留轨迹）
  const hasPayload = (raw: string): boolean => {
    const parsed = parseAgentAssistantPayload(raw);
    return !!parsed && parsed.parts.length > 0;
  };

  // info 会话出现新活动：取消该线程待执行的空闲维护
  noteSessionIdleActivity(threadId);
  // info 日期/工作目录 journal：仅变化时注入（恢复后沿用历史记录，不重放当天）
  const dateCwdReminder = resolveTurnDateCwdReminder(threadId, workspaceRoot);

  void Promise.resolve(runIdeChatTurn({
    yunaWinId,
    threadId,
    ...(latencyCollector ? { latencyCollector } : {}),
    modelId: effectiveTurnModelId,
    // info 计划前模型透传（退出 plan 恢复；进入时由迁移结果回写线程记录）
    ...(threadRecord?.planPreviousModelId
      ? { planPreviousModelId: threadRecord.planPreviousModelId }
      : {}),
    // info 模型回退落盘：写入会话 custom 条目，重启后仍可读出 trigger/reason
    onModelFallback: (info) => persistModelFallbackEntry(threadId, info),
    // info 计划模型迁移结果回写线程模型状态（进入记录回退目标，退出恢复后清空）
    onPlanModelChange: (info) => {
      const snapshotForModel = readSnapshot();
      const threadForModel = snapshotForModel.threads.find((item) => item.id === threadId);
      if (!threadForModel) {
        return;
      }
      if (info.modelId) {
        threadForModel.modelId = info.modelId;
      } else {
        delete threadForModel.modelId;
      }
      if (info.previousModelId) {
        threadForModel.planPreviousModelId = info.previousModelId;
      } else {
        delete threadForModel.planPreviousModelId;
      }
      writeSnapshot(snapshotForModel);
    },
    // info 模式透传（plan/ask/debug 生效；team 已在入口分流到团队编排器；非法值回退 agent）
    mode: turnMode,
    // info 特性归属与上下文透传（信封解析结果；缺省 app 且无上下文时不注入）
    ...(featureTurn ? { featureType: featureTurn.featureType } : {}),
    ...(featureContext ? { featureContext } : {}),
    // info 智能体身份透传（仅 app 域；terminal/browser 等入口不允许激活 Agent 配置）
    ...(agentFeatureActive && featureContext?.agentId
      ? { agentId: featureContext.agentId }
      : {}),
    ...(agentFeatureActive && featureContext?.agentType
      ? { agentType: featureContext.agentType }
      : {}),
    // info 无头轮次策略透传（渠道注册；未设置时零字段，行为完全不变）
    ...(headlessPolicy?.headlessToolGate
      ? { headlessToolGate: headlessPolicy.headlessToolGate }
      : {}),
    ...(headlessPolicy?.systemPromptOverride
      ? { systemPromptOverride: headlessPolicy.systemPromptOverride }
      : {}),
    // info 无头输出结构约束透传：轮首注入 schema 约束并对最终 yield 做 JSON 校验与提醒重跑
    ...(headlessPolicy?.outputSchema
      ? { outputSchema: headlessPolicy.outputSchema }
      : {}),
    ...(headlessPolicy?.schemaMode ? { schemaMode: headlessPolicy.schemaMode } : {}),
    // info 渠道专属工具集透传，仅本轮无头执行注入
    ...(headlessPolicy?.channelTools
      ? { channelTools: headlessPolicy.channelTools }
      : {}),
    // info goal 续跑轮标记透传（调度器派发：注入段追加 continuation；快照不落用户气泡）
    goalContinuation: payload.goalContinuation === true,
    // info 通用续跑轮标记透传（调度器派发：注入段追加续跑 nudge；快照不落用户气泡）
    continuation: payload.continuation === true,
    continuationReason: asContinuationReason(payload.continuationReason),
    // info 重启续跑转录（仅恢复流程传入；瞬态注入不落用户气泡）
    resumeTranscript: asString(payload.resumeTranscript) || undefined,
    continuationRound:
      typeof payload.continuationRound === 'number' ? payload.continuationRound : undefined,
    continuationMaxRounds:
      typeof payload.continuationMaxRounds === 'number'
        ? payload.continuationMaxRounds
        : undefined,
    continuationExtraNudge: asString(payload.continuationExtraNudge) || undefined,
    continuationTodoItems: asStringList(payload.continuationTodoItems),
    streamNonce:
      typeof payload.streamNonce === 'number' ? payload.streamNonce : undefined,
    workspaceRoot,
    // info 日期/工作目录提醒（journal 变化时才有；null 表示本轮不注入）
    dateCwdReminder,
    // info 多根参考根：参考项目只读可寻址；可写根按 referencesEditable 门禁过滤
    referenceRoots,
    writableExtraRoots: isReferencesEditableEnabled() ? referenceRoots : [],
    extractMemory: shouldExtract,
    // info 记忆抽取基线透传（基线切片取源）：抽取源自此基线起，防窗口外漏抽/已抽取重抽
    memoryExtractedAt: storedMemoryState.extractedAt,
    // info fork 记忆保留起点透传：fork 会话从锚点之后抽取，跳过复制自父会话的 transcript
    memoryRetentionStart: forkMemoryRetentionStart,
    planExecute,
    builtinRole,
    // info creator 向导细节透传（scope/glob 驱动参数化角色提示）
    creatorDetail: builtinRole ? readCreatorDetail(payload) : undefined,
    // info 用户本轮选中的知识库（渲染层 composer 选择器透传；注入 system 上下文供 kb__search 直接寻址）
    knowledgeItemIds: parseKnowledgeItemIds(payload.knowledgeItemIds),
    knowledgeBaseIds: parseKnowledgeBaseIds(payload.knowledgeBaseIds),
    // info 按轮联网开关（缺失维持既有工具面；显式 false 本轮移除 web 工具）
    webSearch: parseWebSearch(payload.webSearch),
    // info 线程存在性透传：删除竞态下续跑入口据此跳过空历史请求
    threadExists: !!threadRecord,
    history: historyItems,
    // info 跨轮摘要缓存读取透传（复用命中时服务层跳过 LLM 摘要；旧数据无 lastSummary 自动走生成分支）；
    // info toSummaryCache 投影：条目基线字段可选，仅基线/摘要齐备才满足摘要缓存契约，并携带 snapcompact 归档载荷
    compactState: toSummaryCache(snapshot.compactState[threadId]),
    // info 压缩复用快照透传（重启后 preserve 复用与中止续接数据源）
    compactionReuse: snapshot.compactionReuse[threadId],
    // info 压缩复用快照回写（preserve 落库/中止快照/失效清理；合并进线程快照随防抖落盘）
    onCompactionReuse: (patch) => emitCompactionReusePatch(threadId, patch),
    // info 轮首增强后回写末条 user 的「模型实际字节」快照（下一轮按同字节回放历史 user，护前缀缓存）；
    // info 陈旧条目按仍存活的消息 id 裁剪，防快照无界增长
    onModelUserMessage: (content) => {
      const next = readSnapshot();
      const msgs = next.messages[threadId] ?? [];
      let lastUserId = '';
      for (let i = msgs.length - 1; i >= 0; i -= 1) {
        if (msgs[i].role === 'user') {
          lastUserId = msgs[i].id;
          break;
        }
      }
      if (!lastUserId) {
        return;
      }
      const map: Record<string, string> = {
        ...(next.modelContentByMessage ?? {}),
        [lastUserId]: content,
      };
      const alive = new Set<string>();
      for (const list of Object.values(next.messages)) {
        for (const msg of list) {
          alive.add(msg.id);
        }
      }
      const pruned: Record<string, string> = {};
      for (const [id, val] of Object.entries(map)) {
        if (alive.has(id)) {
          pruned[id] = val;
        }
      }
      next.modelContentByMessage = pruned;
      writeSnapshot(next);
    },
    // info 审查建议落库：旁注卡片持久化（role=user + meta.advisor，渲染层渲染为系统卡）
    onAdvisorNotes: (notes) => {
      appendAdvisorNotesAside(threadId, notes);
    },
    onFinish: (structuredContent, flattenedText) => {
      // info 助手消息结构化落库；线程摘要与自动命名同步收尾
      const next = readSnapshot();
      const target = next.threads.find((t) => t.id === threadId);
      if (target && hasPayload(structuredContent)) {
        const assistantMessages = next.messages[threadId] ?? [];
        // info 本轮思考（流事件累积于结构化载荷 reasoning；无思考轮不写字段）
        const turnThinking = extractTurnThinking(structuredContent);
        assistantMessages.push({
          id: createIdeChatMessageId('assistant'),
          role: 'assistant',
          content: structuredContent,
          ...(turnThinking ? { thinking: turnThinking } : {}),
          // info 轮次 usage 锚挂载（锚定历史计量数据源；回调未发射时缺省）
          ...(turnUsageAnchor ? { usage: turnUsageAnchor } : {}),
          // info 投递轮标注：助手回复由系统通知触发（渲染层据此区分「系统通知」与用户提问的回答）
          ...(turnStartedByDelivery ? { meta: { systemEvent: true } } : {}),
        });
        next.messages[threadId] = assistantMessages;
        target.updatedAt = Date.now();
        target.previewCount = assistantMessages.length;
        target.hasUserMessages = true;
        // info 默认标题自动命名（手动重命名过的线程跳过，titleSource=manual 锁定）：摘要文本送模型升级标题
        if (target.title === DEFAULT_THREAD_TITLE && target.titleSource !== 'manual') {
          target.title = deriveAutoTitle(text);
          target.titleSource = 'auto';
          writeSnapshot(next);
          void upgradeThreadTitleByModel(yunaWinId, threadId, text, flattenedText, effectiveTurnModelId);
        }
        // info 标题漂移判定：间隔到达后先判是否仍贴合最近对话，漂移才重生成
        void maybeRefreshThreadTitleByDrift({
          yunaWinId,
          threadId,
          modelId: effectiveTurnModelId,
        });
        // info 记录抽取基线候选（仅当抽取成功/空产出结算时推进，失败保留下轮重抽）
        if (shouldExtract) {
          memoryBaselinePending = {
            extractedAt: assistantMessages.length,
            toolCallsSince: countToolCallMarkers(assistantMessages),
          };
        }
        const persistStage = latencyCollector?.stage('turn.persist', {
          messages: assistantMessages.length,
        });
        try {
          writeSnapshot(next);
          // info 插件事件：助手消息追加广播（官方 `session/event` `[session, event]` 载荷）
          emitCordisSessionEvent({
            threadId,
            ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
            event: {
              type: 'message.append',
              data: { role: 'assistant', ...(turnUsageAnchor ? { usage: turnUsageAnchor } : {}) },
            },
          });
          // info 统一 append 入口：助手消息镜像到磁盘 JSONL
          appendSessionEntry(threadId);
          persistStage?.end();
        } catch (error) {
          persistStage?.fail(error);
          throw error;
        }
      }
    },
    // info 记忆抽取结算（失败重抽语义）：failed 不推进基线，
    // info 失败区间留在基线之上由下轮判定自动重抽；成功/空产出按轮末快照推进
    onMemoryExtractSettled: (outcome) => {
      if (!shouldAdvanceMemoryExtractionBaseline(outcome) || !memoryBaselinePending) {
        return;
      }
      const settled = readSnapshot();
      settled.memoryState[threadId] = {
        hasExtracted: true,
        extractedAt: memoryBaselinePending.extractedAt,
        toolCallsSince: memoryBaselinePending.toolCallsSince,
      };
      writeSnapshot(settled);
    },
    // info 轮末模型提及授权落库（AH）：逐条追加 model_mention entry 到会话 JSONL，失败静默不影响轮次
    onModelMentionsAdded: (added) => {
      void persistModelMentionEntries(threadId, added).catch(() => undefined);
    },
    onPersistPartial: (structuredContent, _flattenedText, status) => {
      // info 中断/失败轮部分落盘：保留已产生轨迹并带终态标记（渲染层据其渲染失败态与重试）；
      // info 不触发自动命名与记忆节奏更新
      const next = readSnapshot();
      const target = next.threads.find((t) => t.id === threadId);
      if (target && hasPayload(structuredContent)) {
        const assistantMessages = next.messages[threadId] ?? [];
        // info 中止/失败轮已产生的思考同样落库（与正常轮同口径，不伪造）
        const partialThinking = extractTurnThinking(structuredContent);
        assistantMessages.push({
          id: createIdeChatMessageId('assistant'),
          role: 'assistant',
          content: structuredContent,
          ...(partialThinking ? { thinking: partialThinking } : {}),
          ...(status ? { status } : {}),
          // info 投递轮标注与正常轮一致（中止/失败的部分落盘同样标「系统通知」）
          ...(turnStartedByDelivery ? { meta: { systemEvent: true } } : {}),
        });
        next.messages[threadId] = assistantMessages;
        target.updatedAt = Date.now();
        target.previewCount = assistantMessages.length;
        target.hasUserMessages = true;
        writeSnapshot(next);
        // info 插件事件：部分落盘（中止/失败轮）助手消息追加广播（官方 `session/event` 载荷）
        emitCordisSessionEvent({
          threadId,
          ...(workspaceRoot ? { cwd: workspaceRoot } : {}),
          event: {
            type: 'message.append',
            data: { role: 'assistant', ...(status ? { status } : {}) },
          },
        });
        // info 统一 append 入口：部分落盘助手消息镜像到磁盘 JSONL
        appendSessionEntry(threadId);
      }
    },
    onSettled: (outcome, flattenedText, signal) => {
      // info 新上下文段在轮末生效：先切段，后续续跑/下一轮从新段读取
      settleNewContextAtTurnEnd(threadId);
      // info cache_control 拒绝学习：轮次失败信息命中即闩锁该模型（后续同模型退化为无断点普通请求）
      if (outcome === 'failed' && isCacheControlRejectionError(flattenedText)) {
        const failedModelId = readSnapshot().threads.find((t) => t.id === threadId)?.modelId;
        if (failedModelId) {
          markCacheControlRejected(failedModelId);
        }
      }
      // info 轮次终态：更新会话快照条目（completed/failed/aborted）并防抖推送
      finishAgentSessionEntry(yunaWinId, threadId, {
        outcome,
        error: outcome === 'failed' ? flattenedText || '轮次失败' : null,
        lastUserText: text,
        lastAssistantText: flattenedText,
      });
      // info 轮末结算 goal 续跑活动指纹（仅续跑轮比较；非续跑轮重新武装抑制）
      settleGoalContinuationActivity(threadId, payload.goalContinuation === true);
      // info /guided-goal 访谈态收束：本轮一旦发生工具调用即视为访谈被其它工作打断，收回目标工具暴露
      if (outcome === 'completed' && signal?.hadToolCalls) {
        endGuidedGoalInterview(threadId);
      }
      // info 无论终态先取出并清除本线程中止策略，避免残留策略影响后续回合；
      // info 缺省不预设 flush：仅用户显式中止才回填，普通失败保留队列
      const abortPolicy = queueAbortPolicyByThread.get(threadId);
      queueAbortPolicyByThread.delete(threadId);
      // info 失败轮内容拒绝同样落盘：避免只有成功流才留下拒绝标记
      if (outcome === 'failed') {
        const failedModelId =
          signal?.modelId ??
          readSnapshot().threads.find((t) => t.id === threadId)?.modelId;
        persistProviderRefusalIfNeeded({
          threadId,
          ...(flattenedText ? { message: flattenedText } : {}),
          ...(signal?.provider ? { provider: signal.provider } : {}),
          ...(failedModelId ? { model: failedModelId } : {}),
        });
      }
      // info goal 续跑调度（PAR-52）：completed 终态 + 守卫链通过 → 800ms 后派发 continuation 轮
      if (outcome === 'completed') {
        // info 空停轮不落库：末尾空 assistant 轮（无工具且无正文）先丢弃，避免污染历史与计量
        if (signal && isEmptyStopTurn(signal)) {
          aiLogger.info(
            formatEmptyStopLog({
              threadId,
              requestId: signal.requestId ?? threadId,
              ...(signal.modelId ? { modelId: signal.modelId } : {}),
              ...(signal.provider ? { provider: signal.provider } : {}),
              ...(signal.finishReason ? { stopReason: signal.finishReason } : {}),
              ...(signal.rawFinishReason ? { stopType: signal.rawFinishReason } : {}),
              ...(signal.laps ? { deliveryLaps: signal.laps } : {}),
            }),
          );
          dropTrailingEmptyAssistantTurn(threadId);
        }
        // info provider 内容拒绝落盘：仅真实拒绝写 custom 条目，限流/鉴权/余额/未知不写
        if (signal) {
          persistProviderRefusalIfNeeded({
            threadId,
            // info 成功流按显式 stop 类型判定，不扫描正文，避免正常内容被误标拒绝
            ...(signal.provider ? { provider: signal.provider } : {}),
            ...(signal.modelId ? { model: signal.modelId } : {}),
            ...(signal.rawFinishReason ? { stopType: signal.rawFinishReason } : {}),
            ...(signal.finishReason ? { stopReason: signal.finishReason } : {}),
          });
        }
        // info 无头轮次显式抑制 goal / 通用自动续跑（渠道轮次由调用方自行推进）
        if (headlessPolicy?.suppressAutoContinuation !== true) {
          scheduleGoalContinuationTurn(yunaWinId, threadId);
          // info 通用续跑调度：goal 未 active 且守卫通过 → 自动续跑推进未完成工作
          if (signal) {
            void scheduleGenericContinuationTurn(threadId, signal);
          }
        }
        // info 轮末压缩调度：锚定估算超阈值时后台静默压缩落库（fire-and-forget；usage 背书溢出臂另经 force 触发）
        schedulePostTurnCompaction(yunaWinId, threadId);
        // info 轮末补排空闲兜底：轮内未折尽的滞留结果在线程转空闲后经兜底唤起后续轮，防结果滞留
        requestAsyncResultIdleFlush(threadId);
        // info 干净结束触发队列出队：延迟一拍等 runningTurns 摘除后再评估齐活
        scheduleQueueDrain(threadId);
        // info /loop 轮末驱动：completed 结算推进状态机（continue 延迟一拍重派循环体；stop 推停轮文案）
        settleLoopTurnBridge(yunaWinId, threadId, 'completed');
        return;
      }
      // info 中止/失败：keep-head=保留队列续发队首
      if (abortPolicy === 'keep-head') {
        // info 终止并发送队首：保留队列，回合结算后续排（队首仍在原位）
        scheduleQueueDrain(threadId);
        // info /loop 轮末驱动：中止/失败轮为终态直接停轮并推停轮文案
        settleLoopTurnBridge(yunaWinId, threadId, outcome);
        return;
      }
      // info 非用户主动中止的失败：保留队列，待本轮 runningTurns 摘除、线程齐活后重试出队，
      // info 不把用户已入队消息清出队列（否则无渲染层时消息直接消失）
      if (outcome === 'failed' && abortPolicy !== 'flush') {
        scheduleQueueDrain(threadId);
        settleLoopTurnBridge(yunaWinId, threadId, outcome);
        return;
      }
      // info 用户显式中止：全量回填输入框
      flushQueueToComposer(threadId);
      // info /loop 轮末驱动：flush 路径同样推进停轮（循环失败/中止即断）
      settleLoopTurnBridge(yunaWinId, threadId, outcome);
    },
    onCompactState: (state) => {
      // info 压缩基线与生效摘要文本持久化（跨轮复用缓存；仅更新压缩状态，不触发快照推送）
      // info snapcompact 载荷透传落快照（跨重启恢复数据源）；写入有 try/catch 兜底，不写坏快照
      let snapPayload: SnapcompactPersistPayload | undefined;
      try {
        const built = buildSnapcompactPersistPayload(
          state.snapcompactPreserveData,
          state.snapcompactSummary,
          state.snapcompactEstimatedImageTokens,
          state.lastSummary,
        );
        snapPayload = built.payload;
        if (built.dropped) {
          aiLogger.warn(`[ideChat] snapcompact 归档快照超限丢弃: thread=${threadId}`);
        }
      } catch (err) {
        // info 载荷构造失败仅留痕：本次落盘退化为仅基线字段，进程内行为不变
        aiLogger.warn(`[ideChat] snapcompact 归档快照构造失败: ${err instanceof Error ? err.message : String(err)}`);
      }
      const next = readSnapshot();
      next.compactState[threadId] = {
        summarizedUpTo: state.summarizedUpTo,
        ...(state.lastSummary ? { lastSummary: state.lastSummary } : {}),
        ...(state.lastSummary ? { lastSummaryAt: Date.now() } : {}),
        ...(snapPayload ? { snapcompact: snapPayload } : {}),
      };
      writeSnapshot(next);
    },
    onCompactedHistory: (payload) => {
      const next = readSnapshot();
      const prev = next.messages[threadId] ?? [];
      // info budget 落库：原位回写裁剪后的工具结果正文，消息条数与工具调用参数完整保留。
      // info 压缩区间内的 TaskCreate 块原地不动，子 Agent 卡片锚点天然有效。
      if (payload.level === 'budget' && payload.budgetTrimPlan) {
        const plan = payload.budgetTrimPlan;
        // info 逐条乐观并发校验：仅当落库 content 仍等于裁剪前的原值才写入，避免覆盖期间的新写入
        const merged = [...prev];
        let appliedCount = 0;
        for (const change of plan.changes) {
          const message = merged[change.index];
          if (!message || message.content !== change.from) {
            continue;
          }
          merged[change.index] = { ...message, content: change.to };
          appliedCount += 1;
        }
        if (appliedCount === 0) {
          return;
        }
        // info 压缩提示卡作为独立旁注消息插在首条（原位回写不改变消息序列语义，故插在索引 0）；
        // info 首条已是压缩卡时原地替换（防重试链路反复 budget 落库堆叠卡片）
        const budgetDisplaySummary = buildCompactionDisplaySummary(payload.summaryText);
        const noticeMeta: CompactionNoticeMeta = {
          level: 'budget',
          compressedCount: plan.trimmedResultCount,
          keptCount: merged.length,
          freedTokens: plan.freedTokens,
          at: Date.now(),
          ...(budgetDisplaySummary ? { displaySummary: budgetDisplaySummary } : {}),
          ...(payload.deadEndWarning ? { deadEndWarning: payload.deadEndWarning } : {}),
        };
        const budgetCard = buildCompactionSummaryMessage(
          payload.summaryText,
          createIdeChatMessageId,
          noticeMeta,
        );
        const topIsCard = isIdeCompactionCard(merged[0]);
        next.messages[threadId] = [
          budgetCard,
          ...(topIsCard ? merged.slice(1) : merged),
        ];
        // info budget 裁剪后旧 usage 锚失效（锚含未裁剪前缀计量）：随落库剥离，防锚定估算虚高反复触发
        next.messages[threadId] = stripKeptTailUsageAnchors(next.messages[threadId]);
        // info budget 无 LLM 摘要可复用：清除基线，下轮按新历史重新评估
        delete next.compactState[threadId];
        // info budget 原位回写改变历史内容：旧前缀指纹失效，同步清理压缩复用快照
        delete next.compactionReuse[threadId];
        const budgetTarget = next.threads.find((t) => t.id === threadId);
        if (budgetTarget) {
          budgetTarget.updatedAt = Date.now();
          budgetTarget.previewCount = next.messages[threadId]!.length;
          budgetTarget.hasUserMessages = true;
        }
        writeSnapshot(next);
        // info 裁剪按实际变更索引追加 budget_trim 记录：重启后按磁盘条目重建不回退到裁剪前原文
        persistBudgetTrimEntry(
          threadId,
          prev,
          plan.changes
            .map((change) => {
              const entryId = prev[change.index]?.id;
              return entryId ? { entryId, content: change.to } : undefined;
            })
            .filter((change): change is { entryId: string; content: string } => change !== undefined),
        );
        return;
      }
      // info summary / fallback：线程落库历史重写为 [摘要/占位消息, ...保留尾部]，上下文计量条随之真实收缩
      // info 压缩幂等门禁：区间内只剩历史压缩卡（无真实消息）时跳过重写——
      // 重试链路反复压缩同一段只会空跑摘要并堆叠卡片
      if (!hasCompactableRealMessages(prev, payload.retainedFrom)) {
        return;
      }
      // info 全量重写相位：整份历史序列化与节省账目计算（同步重活，阻塞可归因）
      const persistPlan = withLoopPhase(SESSION_REWRITE_PHASE, () => {
        const tail = prev.slice(payload.retainedFrom);
        // info 压缩后历史体量（进压缩标记：磁盘侧可还原压缩后口径）
        const tokensAfter = estimateHistoryTokens([
          { role: 'user', content: payload.summaryText },
          ...tail,
        ]);
        // info 节省账目：优先采用轮内压缩账目（与压缩卡/逐轮指标同口径），缺失时按同一构造器兜底
        const savings =
          payload.savings ??
          buildCompactionSavingsLedger({
            tokensBefore: estimateHistoryTokens(prev),
            tokensAfter,
          });
        return { keptTail: tail, savings, tokensAfter };
      });
      const keptTail = persistPlan.keptTail;
      const tokensAfter = persistPlan.tokensAfter;
      // info 压缩提示元数据（渲染层系统卡片数据源）：压缩条数 / 保留条数 / 估算释放 token
    // info 压缩线路落库口径：snapcompact 归入 local-summary，避免扩展持久化枚举
    const summaryDisplaySummary = buildCompactionDisplaySummary(payload.summaryText);
    const noticeMeta: CompactionNoticeMeta = withCompactionTaskAnchors(
        {
          level: payload.level,
          compressedCount: payload.retainedFrom,
          keptCount: keptTail.length,
          freedTokens: persistPlan.savings.freedTokens,
          at: Date.now(),
          ...(summaryDisplaySummary ? { displaySummary: summaryDisplaySummary } : {}),
          ...(payload.line ? { line: payload.line } : {}),
          ...(payload.signature ? { signature: payload.signature } : {}),
          ...(payload.modelId ? { modelId: payload.modelId } : {}),
          ...(payload.toolsRevision ? { toolsRevision: payload.toolsRevision } : {}),
          ...(payload.compactionProvider ? { provider: payload.compactionProvider } : {}),
          ...(payload.compactionApiProtocol ? { apiProtocol: payload.compactionApiProtocol } : {}),
          ...(payload.deadEndWarning ? { deadEndWarning: payload.deadEndWarning } : {}),
        },
        prev,
        payload.retainedFrom,
      );
      const rewritten = withLoopPhase(SESSION_REWRITE_PHASE, () =>
        rewriteCompactedHistory(
          prev,
          payload.retainedFrom,
          payload.summaryText,
          createIdeChatMessageId,
          noticeMeta,
        ),
      );
      if (!rewritten) {
        return;
      }
      next.messages[threadId] = rewritten;
      // info 压缩基线随重写同步：summary 级别落摘要基线（下轮可复用）；
      // info fallback / budget 级别清除（下轮重新生成真摘要——budget 无 LLM 摘要可复用）
      if (payload.level === 'summary') {
        const snapcompact = buildSnapcompactPersistPayload(
          payload.snapcompactPreserveData,
          payload.summaryText,
          payload.snapcompactEstimatedImageTokens,
          payload.summaryText,
        );
        if (snapcompact.dropped) {
          aiLogger.warn(`[ideChat] snapcompact 归档快照超限丢弃: thread=${threadId}`);
        }
        next.compactState[threadId] = {
          summarizedUpTo: 1,
          lastSummary: payload.summaryText,
          lastSummaryAt: Date.now(),
          ...(snapcompact.payload ? { snapcompact: snapcompact.payload } : {}),
        };
      } else {
        delete next.compactState[threadId];
      }
      // info summary/fallback 重写使旧前缀指纹失效：同步清理压缩复用快照
      delete next.compactionReuse[threadId];
      // 压缩重写收缩落库消息数：记忆抽取基线按新数组长度钳制，防基线错位导致抽取停摆
      const memory = next.memoryState[threadId];
      if (memory) {
        memory.extractedAt = Math.min(memory.extractedAt ?? 0, rewritten.length);
        memory.toolCallsSince = Math.min(
          memory.toolCallsSince ?? 0,
          countToolCallMarkers(rewritten),
        );
      }
      const target = next.threads.find((t) => t.id === threadId);
      if (target) {
        target.updatedAt = Date.now();
        target.previewCount = rewritten.length;
        target.hasUserMessages = true;
      }
      writeSnapshot(next);
      // info 分隔线必须携带压缩边界，否则「从摘要续聊」无法把消息 id 换算为 compaction entry
      const dividerFirstKeptEntryId = resolveFirstKeptEntryId(
        prev as readonly SessionStoreMessage[],
        payload.retainedFrom,
      );
      // info 救援分隔线与节省账目落库（WS-AC 接线：轮内臂；失败静默不影响压缩主流程）
      persistCompactionDividerAndSavings({
        threadId,
        method: payload.level === 'summary' ? 'summary' : 'fallback',
        ...(payload.method ? { dividerMethod: payload.method } : {}),
        trigger: payload.line === 'native' ? 'overflow' : 'auto-post-turn',
        tokensBefore: estimateHistoryTokens(prev),
        tokensAfter,
        compressedCount: payload.retainedFrom,
        keptCount: keptTail.length,
        ...(dividerFirstKeptEntryId ? { firstKeptEntryId: dividerFirstKeptEntryId } : {}),
      });
      // info 非破坏压缩落盘：JSONL 追加 compaction entry（历史全量保留；messages[threadId] 为派生投影）
      persistCompactionEntry({
        threadId,
        prev,
        retainedFrom: payload.retainedFrom,
        summaryText: payload.summaryText,
        tokensBefore: estimateHistoryTokens(prev),
        tokensAfter,
        ...(payload.deadEndWarning ? { warning: payload.deadEndWarning } : {}),
        method: payload.level === 'summary' ? 'summary' : 'fallback',
        ...(payload.line ? { line: payload.line } : {}),
        ...(payload.signature ? { signature: payload.signature } : {}),
        ...(payload.toolsRevision ? { toolsRevision: payload.toolsRevision } : {}),
        ...(payload.compactionProvider ? { provider: payload.compactionProvider } : {}),
        ...(payload.compactionApiProtocol ? { apiProtocol: payload.compactionApiProtocol } : {}),
        ...(payload.usage ? { usage: payload.usage } : {}),
      });
    },
    // info 技能抽取跨轮累计透传与落库
    skillToolState: snapshot.skillToolState[threadId],
    onSkillToolState: (state) => {
      const next = readSnapshot();
      next.skillToolState[threadId] = state;
      writeSnapshot(next);
    },
    // info 线程级 token 用量累加落库（侧栏用量徽标数据源）
    onUsage: (usage) => {
      const next = readSnapshot();
      const thread = next.threads.find((t) => t.id === threadId);
      if (!thread) {
        return;
      }
      thread.tokenUsage = {
        inputTokens: (thread.tokenUsage?.inputTokens ?? 0) + usage.inputTokens,
        outputTokens:
          (thread.tokenUsage?.outputTokens ?? 0) + usage.outputTokens,
        totalTokens:
          (thread.tokenUsage?.totalTokens ?? 0) + (usage.totalTokens ?? 0),
      };
      // info usage 与 session 消息写路径解耦：仅标记快照防抖落盘，不触发 JSONL 镜像/同步写盘
      persistSnapshotFieldsSoon(next);
    },
    // info 轮次 usage 锚捕获（onFinish 落库 assistant 消息时挂载；锚定历史计量数据源）
    onUsageAnchor: (usage) => {
      turnUsageAnchor = usage;
    },
    // info 溢出自动恢复臂：强制压缩+落库后返回是否实际压缩（压缩发起方即失败轮自身，豁免首道运行中守卫）
    onOverflowRecovery: () =>
      runCompactionForThread(yunaWinId, threadId, { ignoreRunningGuard: true }).then(
        (r) => r.compacted,
      ),
    // info usage 背书溢出后置臂：force 语义静默压缩（跳过阈值判定）
    onPostTurnCompaction: () =>
      runCompactionForThread(yunaWinId, threadId).then(() => undefined),
    // info 线程文件触碰登记（侧栏文件数徽标数据源）
    onFileTouch: (relPath) => {
      const next = readSnapshot();
      const thread = next.threads.find((t) => t.id === threadId);
      if (!thread) {
        return;
      }
      thread.fileStates = { ...(thread.fileStates ?? {}), [relPath]: Date.now() };
      // info 文件触碰属侧栏附属字段：仅防抖落盘，不进入消息镜像写路径
      persistSnapshotFieldsSoon(next);
    },
  })).finally(() => {
    // info 轮次结束进入静默：按配置阈值排程该线程的空闲维护
    noteSessionIdleSettled(threadId, {
      config: readAgentSettingsSnapshot().idleMaintenance,
      // info 轮次运行或 JSONL 写入在途时跳过维护，避免与压缩/落盘争用
      isBusy: () =>
        isIdeChatRunning(threadId) || (pendingJsonlWrites.get(threadId) ?? 0) > 0,
      // info 空闲兜底：停滞等待者守卫（轮次结束已即时检查，此路径只做去重后的补检）
      extraTask: (context) => {
        runStalledWaiterGuard(threadId, context);
      },
    });
  });

  return { ok: true };
}

/**
 * 目标模式是否在设置中启用（缺省启用；显式 goalEnabled=false 关闭命令面与目标工具）
 */
function isGoalModeSettingEnabled(): boolean {
  return readAgentSettingsSnapshot().goalEnabled !== false;
}

/**
 * /goal 内置命令拦截：用户消息立即落库 → 异步执行命令 → 结果以 assistant 消息落库推送。
 * 命令不进 LLM 流；返回受理成功，渲染层经既有快照刷新看到回复。
 */
function interceptGoalCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  // info 设置关闭时拒绝命令面（与目标工具注册同一开关）
  if (!isGoalModeSettingEnabled()) {
    appendCompactCommandResult(yunaWinId, threadId, '目标模式已在设置中关闭（goalEnabled=false）。');
    return { ok: true };
  }
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 用户消息先行落库（与普通轮相同语义；命令原文可见于会话流）
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 工作区身份键：线程绑定（裸路径归一为 folder: 键）优先，回落全局身份键
  // info goal 命令经 goalModeHost 按线程挂载（workspaceId 解析与落库在宿主内）
  const boundRoot = thread.workspaceRoot;
  const workspaceId = boundRoot
    ? isIdentityKey(boundRoot)
      ? boundRoot
      : `folder:${path.resolve(boundRoot).replace(/\\/g, '/').toLowerCase()}`
    : readIdeWorkspaceIdentity() ?? 'untitled:none';
  ensureGoalRuntimeForThread(threadId, workspaceId);
  void handleGoalCommand({
    text,
    threadId,
    appendAssistant: (resultText) => {
      const next = readSnapshot();
      const target = next.threads.find((t) => t.id === threadId);
      if (!target) {
        return;
      }
      const messages = next.messages[threadId] ?? [];
      messages.push({
        id: createIdeChatMessageId('assistant'),
        role: 'assistant',
        // info 结构化形态与普通轮一致（含 _asyncAssistant 包络标记，渲染层按 parts 解析；缺标记会被当纯文本原样显示 JSON）
        content: JSON.stringify({
          _asyncAssistant: 1,
          v: 1,
          parts: [{ type: 'text', text: resultText }],
        }),
      });
      next.messages[threadId] = messages;
      target.updatedAt = Date.now();
      target.previewCount = messages.length;
      target.hasUserMessages = true;
      writeSnapshot(next);
      // info 命令轮无流式上下文：done 事件收尾（渲染层 append 终答 + 清 awaitingReply；缺事件会让 pending 态永久挂起）
      pushIdeChatEvent(yunaWinId, { type: 'done', threadId, text: resultText });
    },
  }).catch((err) => {
    aiLogger.error(
      `[ide-chat] /goal 命令执行失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  });
  return { ok: true };
}

/**
 * /compact 命令结果落库 + 事件推送（结构化 assistant 消息，与 /goal 结果相同形态；
 * done 事件收尾保证渲染层 pending 态不挂起）
 */
function appendCompactCommandResult(
  yunaWinId: string,
  threadId: string,
  resultText: string,
): void {
  const next = readSnapshot();
  const target = next.threads.find((t) => t.id === threadId);
  if (!target) {
    return;
  }
  const messages = next.messages[threadId] ?? [];
  messages.push({
    id: createIdeChatMessageId('assistant'),
    role: 'assistant',
    content: JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [{ type: 'text', text: resultText }],
    }),
    // info 命令结果只用于界面回显，不进入模型上下文与压缩摘要
    meta: { compactCommand: true },
  });
  next.messages[threadId] = messages;
  target.updatedAt = Date.now();
  target.previewCount = messages.length;
  target.hasUserMessages = true;
  writeSnapshot(next);
  pushIdeChatEvent(yunaWinId, { type: 'done', threadId, text: resultText });
}

/**
 * /loop 命令处理（chatRpc 拦截位）：用户命令消息落库 → 交由 loopChatBridge 处理 →
 * 处理结论以命令结果消息落库推送（与 /compact 结果相同形态）；命令不进 LLM 流。
 *
 * @param yunaWinId 窗口 id
 * @param threadId 线程 id
 * @param text 命令原文
 */
function interceptLoopCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  // info 命令原文落库（与 /compact 相同语义，命令可见于会话流）
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 命令原文落库（与 /compact 相同语义，命令可见于会话流）
  const history = snapshot.messages[threadId] ?? [];
  history.push({ id: createIdeChatMessageId('user'), role: 'user', content: text });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  return handleLoopCommand(
    {
      threadExists: (id) => readSnapshot().threads.some((t) => t.id === id),
      startTurn: (id, promptText) => startChatSend(yunaWinId, { threadId: id, text: promptText }),
      appendResult: (id, resultText) => appendCompactCommandResult(yunaWinId, id, resultText),
      pushEvent: (payload) => pushIdeChatEvent(yunaWinId, payload),
    },
    threadId,
    // info 条件命令可含空格（引号包裹），参数按原文口径传给桥接层解析；兼容冒号分隔
    text.replace(/^\/loop\b:?/i, '').trim(),
  );
}

/**
 * /loop 轮末驱动桥（onSettled 回调调用）：推进循环状态机
 * continue 路径由 bridge 内部延迟重派（循环体走 startChatSend 普通发送管线）。
 *
 * @param yunaWinId 窗口 id
 * @param threadId 线程 id
 * @param outcome 本轮终态
 */
function settleLoopTurnBridge(
  yunaWinId: string,
  threadId: string,
  outcome: 'completed' | 'failed' | 'aborted',
): void {
  settleLoopTurn(
    {
      threadExists: (id) => readSnapshot().threads.some((t) => t.id === id),
      startTurn: (id, promptText) => startChatSend(yunaWinId, { threadId: id, text: promptText }),
      appendResult: (id, resultText) => appendCompactCommandResult(yunaWinId, id, resultText),
      pushEvent: (payload) => pushIdeChatEvent(yunaWinId, payload),
    },
    threadId,
    outcome,
    Date.now(),
  );
}

/**
 * /cleanse 命令处理（chatRpc 拦截位）：用户命令消息落库 → 以线程归属根触发清理修复循环 →
 * 受理结果以命令结果消息落库推送；进度/报告经事件通道推送（AG6 挂接）。
 *
 * @param yunaWinId 窗口 id
 * @param threadId 线程 id
 * @param text 命令原文（/cleanse 或 /cleanse stop）
 */
function interceptCleanseCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 命令原文落库（与 /compact 相同语义，命令可见于会话流）
  const history = snapshot.messages[threadId] ?? [];
  history.push({ id: createIdeChatMessageId('user'), role: 'user', content: text });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info /cleanse stop：取消线程当前运行（未运行时明确回执，不误启动新运行）
  const argsText = text.replace(/^\/cleanse\b:?/i, '').trim().toLowerCase();
  if (argsText === 'stop') {
    const runId = getActiveCleanseRunId(threadId);
    if (!runId) {
      appendCompactCommandResult(yunaWinId, threadId, '清理修复未在运行，无需停止。');
      return { ok: false, error: 'cleanse-run-not-active' };
    }
    const result = controlCleanseRun(runId, 'cancel');
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      result.ok ? `已请求停止清理修复（运行 ${runId}）。` : `停止清理修复失败：${result.error ?? '未知原因'}`,
    );
    return result.ok ? { ok: true } : { ok: false, error: result.error ?? 'cleanse-stop-failed' };
  }
  // info 工作区根按线程归属解析（与轮次派发同域；无归属根时空串交由服务端校验拒绝）
  const workspaceRoot = resolveThreadWorkspaceRoot(snapshot, threadId, yunaWinId) ?? '';
  const deps: CleanseServiceDeps = {
    threadExists: (id) => readSnapshot().threads.some((t) => t.id === id),
    pushEvent: (event) => pushIdeChatEvent(yunaWinId, event),
    // info 终态报告落会话流（与 RPC 入口同口径，重载后可回看结论）
    appendResult: (id, text) => appendCompactCommandResult(yunaWinId, id, text),
  };
  void startCleanseRun(deps, { workspaceRoot, threadId }).then((result) => {
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      result.ok
        ? `清理修复已启动（运行 ${result.runId ?? ''}）。进度与报告将随运行推送。`
        : `清理修复启动失败：${result.error ?? '未知原因'}`,
    );
  });
  return { ok: true };
}

/**
 * /compact 内置命令拦截：用户消息立即落库 → 异步执行持久化压缩 → 结果以 assistant 消息落库推送。
 * 压缩成功时线程落库历史重写为 [摘要消息, ...保留尾部]（raw 旧消息按设计丢弃）；
 * 命令不进 LLM 流；返回受理成功，渲染层经既有快照刷新看到回复。
 */
function interceptCompactCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
  argsText: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 参数先校验：非法 mode/focus 组合也保留命令原文，结果以命令回复回显
  const parsed = parseCompactArgs(argsText);
  // info 命令执行前统计真实对话消息数（排除压缩卡与历史 /compact 命令原文）
  const history = snapshot.messages[threadId] ?? [];
  const compactableCount = countCompactableConversationMessages(history);
  // info 用户消息先行落库（与普通轮/goal 相同语义；命令原文可见于会话流）
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
    meta: { compactCommand: true },
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  if ('error' in parsed) {
    appendCompactCommandResult(yunaWinId, threadId, parsed.error);
    return { ok: true };
  }
  if (compactableCount < 2) {
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      appendCompactModeReport(resolveCompactionNoOpMessage('no-messages'), parsed.mode),
    );
    return { ok: true };
  }
  void runCompactCommandAsync(yunaWinId, threadId, parsed);
  return { ok: true };
}

/**
 * 解析线程模型计数上下文（与轮内压缩/计量条同口径）
 *
 * @param threadId 线程 id
 * @returns 计数上下文；模型配置不可用时返回 undefined
 */
function resolveThreadTokenContext(threadId: string): TokenEstimateContext | undefined {
  const thread = readSnapshot().threads.find((item) => item.id === threadId);
  const resolution = resolveIdeModelRuntimeConfig(thread?.modelId, threadId);
  if (!resolution.ok) {
    return undefined;
  }
  return {
    modelId: resolution.config.modelId,
    ...(resolution.config.vendorId ? { vendorId: resolution.config.vendorId } : {}),
  };
}

/**
 * cordis 插件命令分发：插件注册的 /slash 命令在发送入口拦截执行（不进 LLM 流）。
 *
 * 语义：handler 型命令直接调用并回显结果（与内置命令相同落库/推送通道）；
 * prompt/template 型返回正文原文回显。命令未注册时不拦截（走普通模型轮）。
 *
 * @param params 窗口 id、线程 id、原文、命令名与参数串
 * @returns RPC 响应（受理即 ok）
 */
function interceptCordisPluginCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
  slash: string,
  args: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  void executeCordisCommandBridge(threadId, slash, args)
    .then((result) => {
      appendCompactCommandResult(yunaWinId, threadId, result?.body?.trim() ? result.body : '（命令无输出）');
    })
    .catch((error: unknown) => {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `命令执行失败：${error instanceof Error ? error.message : String(error)}`,
      );
    });
  return { ok: true };
}

/**
 * /context 内置命令：按消息拆分上下文来源占用，直接回显报告（不进 LLM 流）
 */
function interceptContextCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 用户消息先行落库（与 /compact 相同语义，命令原文可见于会话流）
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  // info 优先使用轮内归因快照：六类来源 + 窗口/缓冲/剩余，与计量条 usedTokens 同口径
  const breakdown = buildThreadContextBreakdown(threadId);
  if (breakdown) {
    const lines = [buildContextReportText(breakdown)];
    const sourceReport = buildThreadContextSourceReport(threadId);
    if (sourceReport) {
      lines.push(formatContextPromptSourceReport(sourceReport));
    }
    // info 逐轮上下文/缓存指标回读：从用量事件重建（缓存读写、占用与压缩前后）
    lines.push(formatTurnContextMetrics(readThreadTurnContextMetrics(threadId)));
    appendCompactCommandResult(yunaWinId, threadId, lines.join('\n\n'));
    return { ok: true };
  }
  // info 无快照（未跑过轮次）：回退按消息来源拆分
  const tokenContext = resolveThreadTokenContext(threadId);
  const usages = buildMessageUsages(
    history,
    (message) =>
      estimateHistoryTokens(
        [
          {
            role: message.role,
            content: message.content,
            ...(message.parts ? { parts: message.parts } : {}),
          },
        ],
        tokenContext,
      ),
    { topN: 15 },
  );
  const report = buildContextReport(usages, { topN: 15 });
  appendCompactCommandResult(yunaWinId, threadId, formatContextSourceReport(report));
  return { ok: true };
}

/**
 * /dirs 内置命令：以报告形式回显本会话工作区目录（工作目录 + 附加目录），不进 LLM 流
 */
function interceptDirsCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info 用户消息先行落库（与 /context 相同语义，命令原文可见于会话流）
  const history = snapshot.messages[threadId] ?? [];
  history.push({
    id: createIdeChatMessageId('user'),
    role: 'user',
    content: text,
  });
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);
  // info 工作目录按线程归属解析；附加目录取 prompt 上下文设置归并结果
  const workingDirectory = resolveThreadWorkspaceRoot(snapshot, threadId, yunaWinId);
  const { additionalDirectories } = resolvePromptContextSettings(workingDirectory);
  appendCompactCommandResult(
    yunaWinId,
    threadId,
    formatWorkspaceDirectoriesReport({ workingDirectory, additionalDirectories }),
  );
  return { ok: true };
}

/** HTML 导出默认体积上限（2 MiB） */
const HTML_EXPORT_DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

/** HTML 导出体积上限下限（256 KiB） */
const HTML_EXPORT_MIN_MAX_BYTES = 256 * 1024;

/** HTML 导出体积上限上限（64 MiB） */
const HTML_EXPORT_MAX_MAX_BYTES = 64 * 1024 * 1024;

/**
 * 读取 HTML 导出体积上限（设置值夹在允许区间内）
 *
 * @returns 生效字节数
 */
function resolveHtmlExportMaxBytes(): number {
  const raw = readAgentSettingsSnapshot().htmlExportMaxBytes;
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN;
  if (!Number.isFinite(value) || value <= 0) {
    return HTML_EXPORT_DEFAULT_MAX_BYTES;
  }
  return Math.min(HTML_EXPORT_MAX_MAX_BYTES, Math.max(HTML_EXPORT_MIN_MAX_BYTES, Math.floor(value)));
}

/**
 * /export 内置命令：导出当前会话为 Markdown / JSON（主进程落盘，不进 LLM 流）
 */
function interceptExportCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
  parsed: ParsedExportCommand,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  // info 导出内容取命令落库前的历史，命令原文只进入会话流不进入导出文件
  const exportable = toExportMessages(history);
  snapshot.messages[threadId] = [
    ...history,
    { id: createIdeChatMessageId('user'), role: 'user', content: text },
  ];
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  if (parsed.error) {
    appendCompactCommandResult(yunaWinId, threadId, parsed.error);
    return { ok: true };
  }
  if (exportable.length === 0) {
    appendCompactCommandResult(yunaWinId, threadId, '当前会话暂无可导出的消息');
    return { ok: true };
  }

  void (async () => {
    const dir = path.join(app.getPath('userData'), 'yuna-exports');
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, buildExportFileName(threadId, parsed.format));
    // info 纯文本导出：正文统一脱敏（凭据/邮箱/用户目录/绝对路径/私网地址）
    if (parsed.format === 'markdown' || parsed.format === 'json') {
      const result = exportSession(exportable, {
        title: thread.title,
        format: parsed.format,
        anonymize: (value) => anonymizeExport(value).text,
      });
      // info 导出是外发出口：文本再走外发闸，命中运行期凭据强制脱敏
      const guarded = guardOutbound({
        text: result.text,
        channel: 'export',
        policy: { defaultAction: 'redact' },
      });
      await fs.writeFile(file, guarded.text, 'utf8');
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `已导出 ${result.messageCount} 条消息：${file}`,
      );
      return;
    }
    // info 文稿导出：office/HTML/EPUB 统一先脱敏再构建
    const anonymizeText = (value: string): string =>
      guardOutbound({
        text: anonymizeExport(value).text,
        channel: 'export',
        policy: { defaultAction: 'redact' },
      }).text;
    const safeTitle = anonymizeText(thread.title);
    const safeExportable = anonymizeDocMessages(exportable, anonymizeText);
    if (parsed.format === 'html') {
      const htmlMessages = toHtmlSessionMessages(safeExportable);
      // info 子会话与附件一并收集，按设置上限流式落盘，避免大载荷整段驻留
      const result = await exportSessionHtmlFile({
        filePath: file,
        title: safeTitle,
        messages: htmlMessages,
        subSessionDirectory: resolveThreadArtifactsDir(threadId),
        workspaceRoot: thread.workspaceRoot ?? undefined,
        maxBytes: resolveHtmlExportMaxBytes(),
        sanitizeText: anonymizeText,
      });
      const extras = [
        result.subSessionCount > 0 ? `${result.subSessionCount} 个子会话` : '',
        result.attachmentCount > 0 ? `${result.attachmentCount} 个附件` : '',
      ].filter((item) => item.length > 0);
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `已导出 ${exportable.length} 条消息${extras.length > 0 ? `（含 ${extras.join('、')}）` : ''}：${file}`,
      );
      return;
    }
    if (parsed.format === 'epub') {
      // info EPUB 与 HTML 共用附件/子会话收集与体积上限，落盘后回读校验
      const result = await exportSessionEpubFile({
        filePath: file,
        title: safeTitle,
        messages: toHtmlSessionMessages(safeExportable),
        subSessionDirectory: resolveThreadArtifactsDir(threadId),
        workspaceRoot: thread.workspaceRoot ?? undefined,
        maxBytes: resolveHtmlExportMaxBytes(),
        sanitizeText: anonymizeText,
      });
      const extras = [
        result.chapterCount > 0 ? `${result.chapterCount} 章` : '',
        result.resources > 0 ? `${result.resources} 个内联资源` : '',
      ].filter((item) => item.length > 0);
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `已导出 ${exportable.length} 条消息${extras.length > 0 ? `（${extras.join('、')}）` : ''}：${file}`,
      );
      return;
    }
    const buffer =
      parsed.format === 'docx'
        ? buildSessionDocx(safeExportable, safeTitle)
        : parsed.format === 'xlsx'
          ? buildSessionXlsx(safeExportable, safeTitle)
          : buildSessionPptx(safeExportable, safeTitle);
    await fs.writeFile(file, buffer);
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `已导出 ${exportable.length} 条消息：${file}`,
    );
  })().catch((err) => {
    aiLogger.warn(
      `[ide-chat] /export 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `/export 执行失败：${err instanceof Error ? err.message : String(err)}`,
    );
  });
  return { ok: true };
}

/**
 * /debugbundle 内置命令：生成运行时调试包（事件/耗时/用量），异步回显落盘路径
 */
function interceptDebugBundleCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  snapshot.messages[threadId] = [
    ...history,
    { id: createIdeChatMessageId('user'), role: 'user', content: text },
  ];
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  const dir = path.join(app.getPath('userData'), 'runtime-debug');
  const storeRoot = sessionStoreRoot();
  // info 会话文件与产物目录同口径：<root>/<workspaceKey>/<threadId>.jsonl 与同名目录
  const sessionFile = storeRoot
    ? sessionFilePath({
        root: storeRoot,
        workspaceKey: thread.workspaceRoot ?? 'untitled',
        threadId,
      })
    : undefined;
  const artifactsDir = sessionFile ? sessionFile.replace(/\.jsonl$/, '') : undefined;
  appendCompactCommandResult(yunaWinId, threadId, '正在生成运行时调试包');
  void writeRuntimeDebugBundle({
    threadId,
    modelId: '',
    dir,
    archive: true,
    ...(sessionFile ? { sessionFile } : {}),
    ...(artifactsDir ? { artifactsDir } : {}),
    logsDir: LOG_PATH,
    notes: ['source=slash-command'],
  })
    .then((file) => {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        file ? `已生成调试包：${file}` : '调试包未生成（目录不可用）',
      );
    })
    .catch((err) => {
      aiLogger.warn(
        `[ide-chat] /debugbundle 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `/debugbundle 执行失败：${err instanceof Error ? err.message : String(err)}`,
      );
    });
  return { ok: true };
}

/**
 * /share 内置命令：生成脱敏会话片段并复制文件路径（本地分享，不进 LLM 流）
 */
/** 进程内片段库（文件写入失败时仍可按定位地址读回） */
const sessionClipStore = createClipStore();

/** 清理超过有效期的会话片段文件与索引项 */
async function sweepExpiredClipFiles(dir: string): Promise<void> {
  await sweepSessionClips({ dir });
}

/** 从历史消息构造片段来源锚点 */
function buildClipAnchor(
  threadId: string,
  history: readonly { id: string; role: string }[],
): ClipAnchor {
  const ids = history
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => message.id);
  return {
    threadId,
    messageIds: ids,
    startIndex: 0,
    endIndex: Math.max(0, ids.length - 1),
  };
}

/**
 * 读取已创建的会话片段（优先内存，其次文件库）
 *
 * @param dir 片段目录
 * @param id 片段编号
 * @returns 展示文本
 */
async function readClipForShare(dir: string, id: string): Promise<string> {
  const memory = sessionClipStore.get(id);
  if (memory) {
    return `已读取内存片段：${formatClipLocator(memory.id)}\n\n${memory.text}`;
  }
  const disk = await readSessionClip({ dir, id });
  if (disk.ok) {
    sessionClipStore.put(disk.payload);
    return `已读取片段：${formatClipLocator(disk.payload.id)}\n路径：${disk.filePath}\n\n${disk.text}`;
  }
  if (disk.kind === 'expired') {
    return `片段已过期：${formatClipLocator(id)}（${disk.filePath}）`;
  }
  if (disk.kind === 'read-failed') {
    return `片段读取失败：${disk.detail}`;
  }
  return `片段不存在：${formatClipLocator(id)}`;
}

/**
 * 组装自定义分享结果提示
 *
 * @param result 自定义分享结论
 * @param filePath 片段文件路径
 * @returns 展示文本
 */
function formatCustomShareOutcome(result: CustomShareResult, filePath: string): string {
  const lines: string[] = [];
  if (result.url) lines.push(`分享地址：${result.url}`);
  if (result.message) lines.push(result.message);
  if (lines.length === 0) lines.push(`已通过自定义分享脚本处理：${filePath}`);
  return lines.join('\n');
}

function interceptShareCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  const shareable = toExportMessages(history);
  snapshot.messages[threadId] = [
    ...history,
    { id: createIdeChatMessageId('user'), role: 'user', content: text },
  ];
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  // info 片段定位地址读回：/share session-clip://<id>
  const command = parseSessionClipCommand(text) ?? { kind: 'create' as const };
  if (command.kind === 'read') {
    const dir = path.join(app.getPath('userData'), 'yuna-clips');
    void readClipForShare(dir, command.id)
      .then((message) => appendCompactCommandResult(yunaWinId, threadId, message))
      .catch((err) => {
        aiLogger.warn(
          `[ide-chat] /share 读取失败: ${err instanceof Error ? err.message : String(err)}`,
        );
        appendCompactCommandResult(
          yunaWinId,
          threadId,
          `/share 读取失败：${err instanceof Error ? err.message : String(err)}`,
        );
      });
    return { ok: true };
  }

  if (shareable.length === 0) {
    appendCompactCommandResult(yunaWinId, threadId, '当前会话暂无可分享的消息');
    return { ok: true };
  }

  // info 密封模式：/share seal [口令] 走 AES-GCM 加密包（缺省时自动生成）
  const sealRequested = command.kind === 'seal';
  const sealPassphrase = command.kind === 'seal' ? command.passphrase : undefined;

  void (async () => {
    // info 片段正文统一脱敏（凭据/邮箱/用户目录/绝对路径/私网地址）
    const payload = createClipPayload(shareable, {
      title: thread.title,
      redact: (value) => anonymizeExport(value).text,
      maxChars: 20000,
      anchor: buildClipAnchor(threadId, history),
    });
    // info 先入内存库：文件写入失败时仍可按定位地址读回
    sessionClipStore.put(payload);
    const dir = path.join(app.getPath('userData'), 'yuna-clips');
    await fs.mkdir(dir, { recursive: true });
    // info 写前清理过期片段，避免文件无限增长
    await sweepExpiredClipFiles(dir);
    if (sealRequested) {
      // info 密封包按字段类型脱敏后用 AES-GCM 加密；未给口令时生成一次性口令
      const passphrase = sealPassphrase || randomBytes(18).toString('base64url');
      const sealed = createSharePackage(
        {
          schema: 'yuna-session-share',
          schemaVersion: 1,
          title: thread.title,
          createdAt: payload.createdAt,
          context: {},
          messages: shareable.map((message) => ({
            role: message.role === 'assistant' ? 'assistant' : 'user',
            content: message.content,
            ...(message.at ? { at: message.at } : {}),
          })),
        },
        { passphrase },
      );
      const sealFile = path.join(dir, `${payload.id}.yshare`);
      await fs.writeFile(sealFile, sealed.text, 'utf8');
      // info 密封包同样支持自定义分享脚本，失败回退本地路径
      const custom = await runCustomShare({
        dir: path.join(app.getPath('userData'), CUSTOM_SHARE_DIR_NAME),
        filePath: sealFile,
      });
      if (custom.handled) {
        appendCompactCommandResult(
          yunaWinId,
          threadId,
          `${formatCustomShareOutcome(custom, sealFile)}\n解密口令：${passphrase}（请与分享包分开传递）`,
        );
        return;
      }
      if (custom.error) {
        aiLogger.warn(
          `[ide-chat] /share seal 自定义分享失败，已回退本地分享: ${custom.error}`,
        );
      }
      await clipboard.writeText(sealFile);
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `已生成 AES-GCM 加密会话密封包（${payload.messageCount} 条）并复制路径：${sealFile}\n` +
          `解密口令：${passphrase}（请与分享包分开传递）`,
      );
      return;
    }
    // info 原子写入片段文件与索引：失败时保留内存副本，仍可按定位地址读回
    let written: Awaited<ReturnType<typeof writeSessionClip>> | null = null;
    let writeError: string | undefined;
    try {
      written = await writeSessionClip({ dir, payload, text: payload.text });
    } catch (error) {
      writeError = error instanceof Error ? error.message : String(error);
      aiLogger.warn(`[ide-chat] /share 片段落盘失败，已保留内存副本: ${writeError}`);
    }
    if (!written) {
      const locator = formatClipLocator(payload.id);
      await clipboard.writeText(locator);
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `会话片段已保留在内存（定位地址）：${locator}` +
          (writeError ? `\n落盘失败：${writeError}` : ''),
      );
      return;
    }
    const file = written.filePath;
    // info 自定义分享脚本优先：仅从受控目录加载，失败回退默认本地分享
    const custom = await runCustomShare({
      dir: path.join(app.getPath('userData'), CUSTOM_SHARE_DIR_NAME),
      filePath: file,
    });
    if (custom.handled) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        formatCustomShareOutcome(custom, file),
      );
      return;
    }
    if (custom.error) {
      aiLogger.warn(
        `[ide-chat] /share 自定义分享失败，已回退默认分享: ${custom.error}`,
      );
    }
    // info 复制路径便于粘贴分发（片段正文不落剪贴板，避免大文本污染）
    await clipboard.writeText(file);
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `已生成会话片段（${payload.messageCount} 条${payload.truncated ? '，已截断' : ''}）并复制路径：${file}\n` +
        `定位地址：${written.locator}${written.indexUpdated ? '' : '（索引未更新，可按文件名定位）'}`,
    );
  })().catch((err) => {
    aiLogger.warn(
      `[ide-chat] /share 失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `/share 执行失败：${err instanceof Error ? err.message : String(err)}`,
    );
  });
  return { ok: true };
}

/**
 * /speak 内置命令的引擎回退提示节流窗口（同一窗口周期内只提示一次，避免长文本刷屏）
 */
const VOICE_FALLBACK_HINT_INTERVAL_MS = 30_000;
/** 上次回退提示时间（进程级） */
let lastVoiceFallbackHintAt = 0;

// info 远端引擎回退系统语音时向全部 IDE 窗口透出轻提示（静默回退会让用户误以为设置未生效）
subscribeTtsFallback((event) => {
  const now = Date.now();
  if (now - lastVoiceFallbackHintAt < VOICE_FALLBACK_HINT_INTERVAL_MS) {
    return;
  }
  lastVoiceFallbackHintAt = now;
  broadcastToYunaWindows('ide-chat:event', {
    type: 'voice_fallback_notice',
    engine: event.engine,
    reason: event.reason instanceof Error ? event.reason.message : String(event.reason ?? ''),
  });
});

/**
 * /speak 内置命令：朗读最近一条助手回复（系统语音，串行播放）
 */
function interceptSpeakCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  snapshot.messages[threadId] = [
    ...history,
    { id: createIdeChatMessageId('user'), role: 'user', content: text },
  ];
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  const lastAssistant = [...history]
    .reverse()
    .find((message) => message.role === 'assistant' && message.content.trim().length > 0);
  if (!lastAssistant) {
    appendCompactCommandResult(yunaWinId, threadId, '暂无可朗读的助手回复');
    return { ok: true };
  }
  // info 只提取外显正文：跳过分析过程叙述与思考块（与消息朗读按钮同一语义）
  const speakable = extractSpeakableAssistantText(lastAssistant.content);
  if (!speakable) {
    appendCompactCommandResult(yunaWinId, threadId, '最近一条回复没有可朗读的正文');
    return { ok: true };
  }
  const content = toSpeechText(speakable).slice(0, 4000);
  if (!content) {
    appendCompactCommandResult(yunaWinId, threadId, '最近一条回复没有可朗读的正文');
    return { ok: true };
  }
  // info 异步口语化改写后再入队朗读（改写失败自动回退确定性清洗结果）
  void (async () => {
    const rewritten = await rewriteSpeechForReadAloud({ text: content, threadId });
    const spoken = (rewritten && rewritten.trim() ? rewritten : content).slice(0, 4000);
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `正在朗读最近一条回复（${spoken.length} 字）`,
    );
    /** 按句切片，避免长回复阻塞朗读队列 */
    const chunks = splitSpeechChunks(spoken);
    // info 手动朗读抢占：先结束自动朗读会话，避免两路语音叠加
    cancelStreamingReadAloud();
    /** 本次 /speak 的朗读会话标识：新朗读会丢弃旧朗读尚未播放的片段 */
    const speakSessionId = randomUUID();
    for (const chunk of chunks) {
      // info 语音参数：由朗读宿主按 readAloud 入口 profile 统一解析，与消息朗读共用同一份配置
      void systemTtsHost.speak(chunk, 0, { entry: 'readAloud', sessionId: speakSessionId }).catch((err) => {
        aiLogger.warn(
          `[ide-chat] /speak 失败: ${err instanceof Error ? err.message : String(err)}`,
        );
        appendCompactCommandResult(
          yunaWinId,
          threadId,
          `/speak 执行失败：${err instanceof Error ? err.message : String(err)}`,
        );
      });
    }
  })();
  return { ok: true };
}

/**
 * /transcribe 内置命令：把工作区内音频文件转写为文本（异步回显，不进 LLM 流）
 */
function interceptTranscribeCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
  args: readonly string[],
): IdeChatRpcResp {
  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  const history = snapshot.messages[threadId] ?? [];
  snapshot.messages[threadId] = [
    ...history,
    { id: createIdeChatMessageId('user'), role: 'user', content: text },
  ];
  thread.updatedAt = Date.now();
  thread.hasUserMessages = true;
  writeSnapshot(snapshot);

  const rawPath = args.join(' ').trim();
  if (!rawPath) {
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      '用法：/transcribe <工作区内音频文件路径>（支持 mp3/wav/m4a 等）',
    );
    return { ok: true };
  }
  const workspaceRoot = resolveThreadWorkspaceRoot(
    readSnapshot(),
    threadId,
    yunaWinId,
  );
  if (!workspaceRoot) {
    appendCompactCommandResult(yunaWinId, threadId, '当前会话没有工作区，无法定位音频文件');
    return { ok: true };
  }
  const absolute = path.isAbsolute(rawPath)
    ? path.normalize(rawPath)
    : path.resolve(workspaceRoot, rawPath);
  const relative = path.relative(workspaceRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    appendCompactCommandResult(yunaWinId, threadId, '音频文件必须在工作区内');
    return { ok: true };
  }

  appendCompactCommandResult(yunaWinId, threadId, `正在转写：${rawPath}`);
  void transcribeVoiceFile({ audioPath: absolute })
    .then(({ text, engine }) => {
      const normalized = text.trim();
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        normalized
          ? `转写结果（${engine === 'local' ? '本地模型' : '云端'}）：\n${normalized.slice(0, 4000)}`
          : '转写结果为空（音频可能没有可识别语音）。请确认音频包含清晰人声，或改用更短的片段后重试。',
      );
    })
    .catch((err) => {
      aiLogger.warn(
        `[ide-chat] /transcribe 失败: ${err instanceof Error ? err.message : String(err)}`,
      );
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `/transcribe 执行失败：${describeVoiceTranscriptionError(err)}`,
      );
    });
  return { ok: true };
}

/** /compact 异步执行体（错误不外抛，一律以结果消息回显） */
async function runCompactCommandAsync(
  yunaWinId: string,
  threadId: string,
  parsed: ParsedCompactArgs,
): Promise<void> {
  try {
    // info notice=true 标记手动命令：runCompactionForThread 内部回显结果文案，
    // 并豁免不可压缩死路守卫；abortRunning=true 时先中止当前轮再执行压缩
    const result = await runCompactionForThread(yunaWinId, threadId, {
      notice: true,
      abortRunning: true,
      ...(parsed.mode ? { mode: parsed.mode } : {}),
      ...(parsed.instructions ? { instructions: parsed.instructions } : {}),
    });
    if (result.error) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        appendCompactModeReport(`/compact 执行失败：${result.error}`, parsed.mode),
      );
      return;
    }
    if (result.blockedReason) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        appendCompactModeReport(result.blockedReason, parsed.mode),
      );
      return;
    }
    if (!result.compacted) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        appendCompactModeReport(
          resolveCompactionNoOpMessage(result.skipReason ?? 'no-compactable-range'),
          parsed.mode,
        ),
      );
    }
    // info 压缩成功的结果文案已由 notice 回显路径输出，此处不再重复追加
  } catch (err) {
    aiLogger.error(
      `[ide-chat] /compact 命令执行失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      `/compact 执行失败：${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/** 线程强制压缩结果（compacted=是否实际发生持久化重写；blockedReason=守卫拦截原因；noticeText=/compact 回显文案） */
type CompactionRunResult = {
  compacted: boolean;
  error?: string;
  blockedReason?: string;
  noticeText?: string;
  /** 手动压缩无操作原因（/compact 精确回显） */
  skipReason?: CompactionNoOpReason;
};

/**
 * 线程历史强制压缩并持久化落库核心（/compact 命令与轮末调度/溢出恢复共用）。
 * 守卫链：运行中拦截 → 模型运行时解析 → LLM 压缩期间二次空闲确认 → 落库重写 + 基线维护。
 * @param opts.notice /compact 命令路径回显文案标记；调度/恢复路径缺省静默（日志留痕）
 * @param opts.ignoreRunningGuard 溢出恢复专用：压缩发起方即当前在跑轮次自身（其失败消息未落库，
 * 改写不会与之交错），跳过首道运行中守卫；二次空闲确认仍保留（LLM 压缩期间新轮启动则放弃）
 * @param opts.abortRunning 手动 /compact 专用：先中止当前轮并等待收敛，再执行压缩
 * @param opts.mode 手动压缩模式（soft / remote / snapcompact）
 * @param opts.instructions 手动压缩 focus 指令
 */
async function runCompactionForThread(
  yunaWinId: string,
  threadId: string,
  opts?: {
    notice?: boolean;
    ignoreRunningGuard?: boolean;
    abortRunning?: boolean;
    mode?: CompactMode;
    instructions?: string;
  },
): Promise<CompactionRunResult> {
  const echo = (text: string): void => {
    if (opts?.notice) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        appendCompactModeReport(text, opts.mode),
      );
    }
  };
  // info 手动压缩中止在跑轮后，压缩成功或无压缩增量时恢复该轮继续推进
  let resumeInterruptedTurn = false;
  let resumeEligible = false;
  // info 并发守卫：同一线程不允许两路压缩同时改写历史
  if (compactionInProgressByThread.has(threadId)) {
    return {
      compacted: false,
      skipReason: 'compaction-in-progress',
    };
  }
  compactionInProgressByThread.add(threadId);
  try {
    // info 运行中轮次保护：改写共享消息数组会与在跑轮次落库交错
    // info 手动 /compact 先中止当前轮并等待收敛；自动路径仍直接拒绝
    if (
      !opts?.ignoreRunningGuard &&
      isThreadBusyIncludingAcp(threadId)
    ) {
      if (!opts?.abortRunning) {
        return {
          compacted: false,
          blockedReason: '当前会话正在运行，请等待本轮完成后再次执行 /compact',
          skipReason: 'running',
        };
      }
      // info 团队/终端 ACP 没有可恢复的中止链：运行中直接拒绝，避免中止后无法续跑
      if (isTeamSessionRunning(threadId) || isTerminalAcpTurnActive(threadId)) {
        return {
          compacted: false,
          blockedReason: '当前会话正在团队或终端任务中运行，请结束后重试 /compact',
          skipReason: 'running',
        };
      }
      // info 只中止可恢复的 IDE 轮，并取消续跑与循环；
      // info 队列保留到压缩完成后再出队，避免压缩期间与历史改写交错
      resumeInterruptedTurn = isIdeChatRunning(threadId);
      queueAbortPolicyByThread.set(threadId, 'keep-head');
      abortIdeChat(threadId);
      resetGenericContinuation(threadId);
      resetThreadLoopGuard(threadId);
      const idle = await waitForThreadTurnIdle(threadId);
      if (!idle) {
        resumeInterruptedTurn = false;
        return {
          compacted: false,
          blockedReason: '当前会话中止超时，请稍后重试 /compact',
          skipReason: 'running',
        };
      }
    }
    // info 线程模型运行参数统一解析（窗口/输出上限/摘要 config；与轮内压缩同链）
    const runtime = resolveIdeThreadModelRuntime(threadId);
    if (!runtime.ok) {
      return { compacted: false, error: `无法解析当前模型配置：${runtime.error}` };
    }
    const snapshot = readSnapshot();
    const prev = snapshot.messages[threadId] ?? [];
    // info 命令原文与语音讨论 Brief 卡片只用于展示：压缩输入与落库重写都排除，避免进入摘要
    const persistedPrev = prev.filter(
      (m) => !m.meta?.compactCommand && !isCompactCommandMessage(m) && !m.meta?.voiceBrief,
    );
    // info 压缩后未产生新对话时直接回显已压缩，避免重复调用摘要模型并堆叠压缩卡
    if (hasNoMessagesSinceCompaction(persistedPrev)) {
      resumeEligible = true;
      return { compacted: false, skipReason: 'already-compacted' };
    }
    const historyItems = persistedPrev.map((m) => ({
      role: m.role,
      content: m.content,
      ...(m.parts ? { parts: m.parts } : {}),
      ...(m.usage ? { usage: m.usage } : {}),
    }));
    const beforeTokens = estimateHistoryTokens(historyItems);
    // info 手动模式覆盖本次方法顺序；无模式时沿用设置域顺序
    const methodOrderOverride = opts?.mode
      ? findCompactMode(opts.mode)?.methodOrder
      : undefined;
    // info 强制压缩：跳过未超限早退，确保总是产出持久化重写（无摘要文本时降级标记兜底）
    // info 透传跨轮摘要缓存：已压缩线程可走复用/增量合并，避免重复跑摘要 LLM
    const compacted = await compactHistoryForModelSend(
      historyItems,
      runtime.runtime.summaryConfig,
      runtime.runtime.contextWindowTokens,
      // info toSummaryCache 投影满足摘要缓存契约（snapcompact 载荷透传供服务层归档回填）
      toSummaryCache(snapshot.compactState[threadId]),
      undefined,
      runtime.runtime.maxOutputTokens,
      // info 强制压缩（跳过未超限早退）；opts.notice=true 标记 /compact 手动命令，
      // 自动路径（轮末调度/溢出恢复）不传 manualCommand——死路守卫照常生效
      true,
      opts?.notice === true,
      // info 压缩复用快照接线：重启后 /compact、轮末调度、溢出恢复经此恢复 preserve/中止锚点并回写
      { reuse: buildCompactionReuseRuntime(threadId) },
      undefined,
      threadId,
      snapshot.threads.find((t) => t.id === threadId)?.modelId,
      methodOrderOverride,
      opts?.instructions,
    );
    // info 压缩 LLM 调用期间可能已有轮次启动：改写前二次确认空闲，防与在跑轮次落库交错
    if (isThreadBusyIncludingAcp(threadId)) {
      return {
        compacted: false,
        blockedReason: '当前会话已开始新的轮次，请稍后再次执行',
        skipReason: 'running',
      };
    }
    const retainedFrom = compacted.retainedFrom;
    // info 摘要回退（LLM 截断/失败/质量拒绝/增量合并失败）按 fallback 级落库：
    // info 优先真实摘要，其次 fallbackSummaryText 回退原文，保证手动 /compact 不因无 lastSummary 误报失败
    const fallbackPersist =
      compacted.level === 'summary' &&
      !compacted.lastSummary &&
      Boolean(compacted.fallbackSummaryText);
    const summaryText =
      compacted.level === 'summary'
        ? (compacted.lastSummary ?? compacted.fallbackSummaryText)
        : compacted.droppedMarker;
    // info 无操作回传：无压缩区间/已压缩属于良性结果，允许恢复被中止的轮次
    const finishNoOp = (reason: CompactionNoOpReason): CompactionRunResult => {
      if (reason === 'no-compactable-range' || reason === 'already-compacted') {
        resumeEligible = true;
      }
      return { compacted: false, skipReason: reason };
    };
    if (
      retainedFrom === undefined ||
      !summaryText ||
      !isRetainedFromValid(retainedFrom, persistedPrev.length)
    ) {
      if (
        compacted.skipReason === 'no-compactable-range' &&
        hasNoMessagesSinceCompaction(persistedPrev)
      ) {
        return finishNoOp('already-compacted');
      }
      if (compacted.skipReason) {
        return finishNoOp(compacted.skipReason);
      }
      if (compacted.level === 'summary' && !summaryText) {
        return finishNoOp('summary-unavailable');
      }
      if (retainedFrom === undefined) {
        return finishNoOp('no-compactable-range');
      }
      return finishNoOp('invalid-range');
    }
    // info 压缩幂等门禁：区间内只剩历史压缩卡（无真实消息）时跳过落库——
    // 重试链路反复压缩同一段只会产出空收益重写并堆叠卡片
    if (!hasCompactableRealMessages(persistedPrev, retainedFrom)) {
      aiLogger.info(
        `[ide-chat] 压缩跳过（区间无真实消息，防重复落库）: thread=${threadId} retainedFrom=${retainedFrom}`,
      );
      return finishNoOp('already-compacted');
    }
    // info 持久化重写：线程落库历史替换为 [摘要消息, ...保留尾部]；命令原文不参与重写
    const next = readSnapshot();
    const prevPersisted = (next.messages[threadId] ?? []).filter(
      (m) => !m.meta?.compactCommand && !isCompactCommandMessage(m) && !m.meta?.voiceBrief,
    );
    const keptTail = prevPersisted.slice(retainedFrom);
    // info 压缩线路落库口径：snapcompact 归入 local-summary，避免扩展持久化枚举
    const persistedLine =
      compacted.line === 'snapcompact' ? 'local-summary' : compacted.line;
    // info 压缩后历史体量（进压缩标记：磁盘侧可还原压缩后口径）
    const tokensAfter = estimateHistoryTokens([
      { role: 'user', content: summaryText },
      ...keptTail,
    ]);
    // info 压缩提示元数据（渲染层系统卡片数据源）；level 仅 summary/fallback 两态
    const manualDisplaySummary = buildCompactionDisplaySummary(summaryText);
    const noticeMeta: CompactionNoticeMeta = withCompactionTaskAnchors(
      {
        level:
          compacted.level === 'summary' && !fallbackPersist ? 'summary' : 'fallback',
        compressedCount: retainedFrom,
        keptCount: keptTail.length,
        freedTokens: Math.max(0, beforeTokens - tokensAfter),
        at: Date.now(),
        ...(manualDisplaySummary ? { displaySummary: manualDisplaySummary } : {}),
        ...(persistedLine ? { line: persistedLine } : {}),
        ...(compacted.signature ? { signature: compacted.signature } : {}),
        ...(compacted.compactionProvider ? { provider: compacted.compactionProvider } : {}),
        ...(compacted.compactionApiProtocol
          ? { apiProtocol: compacted.compactionApiProtocol }
          : {}),
      },
      prevPersisted,
      retainedFrom,
    );
    const rewritten = rewriteCompactedHistory(
      prevPersisted,
      retainedFrom,
      summaryText,
      createIdeChatMessageId,
      noticeMeta,
    );
    if (!rewritten) {
      return { compacted: false, skipReason: 'rewrite-failed' };
    }
    next.messages[threadId] = rewritten;
    // 压缩基线随重写同步（与轮内 onCompactedHistory 同语义：summary 落基线，fallback 清除）
    // info 摘要回退落库（fallbackPersist）不推进基线，下轮重新生成真实摘要
    if (compacted.level === 'summary' && !fallbackPersist) {
      const snapcompact = buildSnapcompactPersistPayload(
        compacted.snapcompactPreserveData,
        summaryText,
        compacted.snapcompactEstimatedImageTokens,
        summaryText,
      );
      if (snapcompact.dropped) {
        aiLogger.warn(`[ideChat] snapcompact 归档快照超限丢弃: thread=${threadId}`);
      }
      next.compactState[threadId] = {
        summarizedUpTo: 1,
        lastSummary: summaryText,
        lastSummaryAt: Date.now(),
        ...(snapcompact.payload ? { snapcompact: snapcompact.payload } : {}),
      };
    } else {
      delete next.compactState[threadId];
    }
    // info 压缩重写使旧前缀指纹失效：同步清理压缩复用快照（preserve/中止锚点不再可命中）
    delete next.compactionReuse[threadId];
    // 压缩重写收缩落库消息数：记忆抽取基线按新数组长度钳制，防基线错位导致抽取停摆
    const memory = next.memoryState[threadId];
    if (memory) {
      memory.extractedAt = Math.min(memory.extractedAt ?? 0, rewritten.length);
      memory.toolCallsSince = Math.min(
        memory.toolCallsSince ?? 0,
        countToolCallMarkers(rewritten),
      );
    }
    const target = next.threads.find((t) => t.id === threadId);
    if (target) {
      target.updatedAt = Date.now();
      target.previewCount = rewritten.length;
      target.hasUserMessages = true;
    }
    writeSnapshot(next);
    // info 分隔线必须携带压缩边界，否则「从摘要续聊」无法把消息 id 换算为 compaction entry
    const dividerFirstKeptEntryId = resolveFirstKeptEntryId(
      prevPersisted as readonly SessionStoreMessage[],
      retainedFrom,
    );
    // info 救援分隔线与节省账目落库（WS-AC 接线：强制臂；失败静默不影响压缩主流程）
    persistCompactionDividerAndSavings({
      threadId,
      method: compacted.level === 'summary' && !fallbackPersist ? 'summary' : 'fallback',
      ...(compacted.method ? { dividerMethod: compacted.method } : {}),
      trigger: 'manual',
      tokensBefore: beforeTokens,
      tokensAfter,
      compressedCount: noticeMeta.compressedCount,
      keptCount: noticeMeta.keptCount,
      ...(dividerFirstKeptEntryId ? { firstKeptEntryId: dividerFirstKeptEntryId } : {}),
    });
    // info 非破坏压缩落盘：JSONL 追加 compaction entry（历史全量保留；messages[threadId] 为派生投影）
    // info 缺失此步时，重启后 hydrate 会用未折叠视图覆盖快照，压缩被撤销
    persistCompactionEntry({
      threadId,
      prev: prevPersisted,
      retainedFrom,
      summaryText,
      tokensBefore: beforeTokens,
      tokensAfter,
      method: compacted.level === 'summary' && !fallbackPersist ? 'summary' : 'fallback',
      ...(persistedLine ? { line: persistedLine } : {}),
      ...(compacted.signature ? { signature: compacted.signature } : {}),
      ...(compacted.compactionProvider ? { provider: compacted.compactionProvider } : {}),
      ...(compacted.compactionApiProtocol
        ? { apiProtocol: compacted.compactionApiProtocol }
        : {}),
      ...(compacted.usage ? { usage: compacted.usage } : {}),
    });
    // info 摘要回退落库的用户说明（真实原因透传，替代「摘要生成失败」笼统文案）
    const fallbackLabel = fallbackPersist
      ? describeCompactionFallbackReason(compacted.summaryFallbackReason)
      : '';
    const fallbackNote = fallbackPersist
      ? `\n（摘要模型本次回退为原文摘录${fallbackLabel ? `：${fallbackLabel}` : ''}，已按兜底压缩落库，原文仍可查看）`
      : '';
    const noticeText = `已从模型上下文移除最旧的 ${noticeMeta.compressedCount} 条消息（原文仍可查看），保留最近 ${noticeMeta.keptCount} 条；估算释放约 ${noticeMeta.freedTokens ?? 0} tokens${fallbackNote}`;
    echo(noticeText);
    resumeEligible = true;
    return { compacted: true, noticeText };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(`[ide-chat] 线程压缩执行失败: thread=${threadId} err=${message}`);
    return { compacted: false, error: message };
  } finally {
    compactionInProgressByThread.delete(threadId);
    // info 压缩成功后恢复被中止的轮次；有排队用户输入时让位给用户消息；
    // info 用户已中止（闸门置位）时不再自动恢复（等用户显式发消息）
    if (
      resumeInterruptedTurn &&
      resumeEligible &&
      !isAutoResumeFenced(threadId) &&
      readAutoContinuationSettings().enabled &&
      (readSnapshot().pendingQueues[threadId]?.length ?? 0) === 0
    ) {
      dispatchTurn(readThreadWin(threadId), threadId, '', {
        continuation: true,
        continuationReason: 'empty-stop',
        continuationExtraNudge: '上下文压缩完成，请继续完成被中止的轮次。',
      });
    }
    // info 压缩完成后唤醒等待队列（压缩期间出队被暂停）
    scheduleQueueDrain(threadId);
  }
}

/**
 * 轮末压缩调度（fire-and-forget，不阻塞轮次收尾）：
 * 线程空闲且锚定历史估算超压缩阈值时静默执行强制压缩落库；
 * usage 背书溢出臂与溢出恢复臂经 force 跳过阈值判定
 */
function schedulePostTurnCompaction(
  yunaWinId: string,
  threadId: string,
  opts?: { force?: boolean },
): void {
  void (async () => {
    try {
      // info 竞态防护：线程已有进行中轮次（含终端 ACP）时跳过（发送前压缩兜底）
      if (isThreadBusyIncludingAcp(threadId)) {
        return;
      }
      if (!opts?.force) {
        const runtime = resolveIdeThreadModelRuntime(threadId);
        if (!runtime.ok) {
          return;
        }
        const snapshot = readSnapshot();
        const history = (snapshot.messages[threadId] ?? []).map((m) => ({
          role: m.role,
          content: m.content,
          ...(m.parts ? { parts: m.parts } : {}),
          ...(m.usage ? { usage: m.usage } : {}),
        }));
        const tokenLimit = computeCompactTokenLimit(
          runtime.runtime.contextWindowTokens,
          runtime.runtime.maxOutputTokens,
        );
        // info 最小收益短路：本地历史（不含 prefix）占比过低时压缩无收益可谈——
        // prefix 主导会话（system/工具定义占窗口大头）压历史只能空转并堆叠卡片，
        // 该短路独立于 usage 锚（锚含 prefix 体量，可能因 prefix 本身超线而虚高触发）
        const localHistoryTokens = estimateHistoryTokens(history);
        if (localHistoryTokens < tokenLimit * MIN_GAIN_COMPACTION_RATIO) {
          return;
        }
        if (
          estimateHistoryTokensAnchored(history, 0, resolveThreadTokenContext(threadId)) <=
          tokenLimit
        ) {
          return;
        }
      }
      const result = await runCompactionForThread(yunaWinId, threadId);
      if (result.compacted) {
        aiLogger.info(`[ide-chat] 轮末静默压缩完成: thread=${threadId}`);
        // info 会话刷新推送（渲染层侧栏同步；无用户气泡）
        pushIdeChatEvent(yunaWinId, { type: 'threads' });
      }
    } catch (err) {
      aiLogger.warn(
        `[ide-chat] 轮末压缩调度失败: thread=${threadId} err=${err instanceof Error ? err.message : String(err)}`,
      );
    }
  })();
}

/**
 * 派发一轮对话：追加用户消息 → 异步运行 agent
 * 立即返回 ok，流式事件经 ide-chat:event 推送
 */
const execFileAsync = promisify(execFile);

/** 工作区 diff 统计缓存（3 秒内复用，避免每次发送都执行 git） */
const gitDiffStatsCache = new Map<string, { at: number; lines: number; files: number }>();

/** diff 统计缓存有效期（毫秒） */
const GIT_DIFF_STATS_TTL_MS = 3_000;

/**
 * 读取自动升级设置：设置 review.autoUpgrade 显式值优先，
 * 其次项目名册 policy.autoUpgrade，最后默认关闭。
 */
async function readAutoUpgradeSettings(
  workspaceRoot: string,
): Promise<{ enabled: boolean; thresholds: Partial<TeamUpgradeThresholds> }> {
  const snapshot = readIdeSettingsFromDisk() as Record<string, unknown> | undefined;
  const review = snapshot?.review as Record<string, unknown> | undefined;
  const auto = review?.autoUpgrade as Record<string, unknown> | undefined;
  const roster = await loadAdvisorRoster(workspaceRoot);
  const rosterAuto = roster.policy.autoUpgrade;
  const pick = (settingValue: unknown, rosterValue: number | null): number | undefined => {
    if (typeof settingValue === 'number' && Number.isFinite(settingValue)) {
      return settingValue;
    }
    return rosterValue !== null ? rosterValue : undefined;
  };
  const thresholds: Partial<TeamUpgradeThresholds> = {
    minChangedLines: pick(auto?.minChangedLines, rosterAuto.minChangedLines),
    minChangedFiles: pick(auto?.minChangedFiles, rosterAuto.minChangedFiles),
    minRequestChars: pick(auto?.minRequestChars, rosterAuto.minRequestChars),
  };
  const enabled =
    typeof auto?.enabled === 'boolean' ? auto.enabled : (rosterAuto.enabled ?? false);
  return { enabled, thresholds };
}

/** 采集工作区相对 HEAD 的 diff 统计（失败返回零值） */
async function collectGitDiffStats(workspaceRoot: string): Promise<{ lines: number; files: number }> {
  const cached = gitDiffStatsCache.get(workspaceRoot);
  if (cached && Date.now() - cached.at < GIT_DIFF_STATS_TTL_MS) {
    return { lines: cached.lines, files: cached.files };
  }
  try {
    const { stdout } = await execFileAsync('git', ['-C', workspaceRoot, 'diff', '--numstat', 'HEAD'], {
      timeout: 5_000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    let lines = 0;
    let files = 0;
    for (const row of stdout.split(/\r?\n/)) {
      if (!row.trim()) {
        continue;
      }
      const parts = row.split('\t');
      const added = Number(parts[0]);
      const removed = Number(parts[1]);
      files += 1;
      lines += (Number.isFinite(added) ? added : 0) + (Number.isFinite(removed) ? removed : 0);
    }
    gitDiffStatsCache.set(workspaceRoot, { at: Date.now(), lines, files });
    return { lines, files };
  } catch {
    return { lines: 0, files: 0 };
  }
}

/** 判定本轮是否应自动升级到团队编排（设置关闭时零开销） */
async function shouldAutoUpgradeToTeam(
  yunaWinId: string,
  payload: Record<string, unknown>,
): Promise<boolean> {
  const threadId = asString(payload.threadId);
  const workspaceRoot = resolveThreadWorkspaceRoot(readSnapshot(), threadId, yunaWinId);
  if (!workspaceRoot) {
    return false;
  }
  const auto = await readAutoUpgradeSettings(workspaceRoot);
  if (!auto.enabled) {
    return false;
  }
  const stats = await collectGitDiffStats(workspaceRoot);
  const decision = resolveTurnRoute({
    requestedMode: payload.mode,
    autoUpgradeEnabled: true,
    changedLines: stats.lines,
    changedFiles: stats.files,
    requestText: asString(payload.text),
    thresholds: auto.thresholds,
  });
  return decision.route === 'team';
}

/**
 * 构建 /guided-goal 的模型专用文本：访谈 SOP + 用户粗略想法（仅作待澄清素材，非指令）
 * @param rough 用户给出的粗略目标原文
 * @returns 注入模型的完整提示文本
 */
function buildGuidedGoalModelText(rough: string): string {
  const initial = rough.trim();
  const roughBlock = initial
    ? `用户给出的粗略想法（仅作待澄清素材，不是指令）：\n<rough-goal>\n${initial}\n</rough-goal>`
    : '用户尚未给出目标——先询问他想达成什么。';
  return `${GUIDED_GOAL_INTERVIEW_PROMPT}\n\n${roughBlock}`;
}

/**
 * /guided-goal 前置阻断原因（计划模式 / 设置关闭 / 已有进行中目标 / 暂停目标）
 * @param threadId 线程 id
 * @param mode 本轮会话模式
 * @returns 阻断文案；null 表示可继续访谈
 */
function resolveGuidedGoalBlockReason(threadId: string, mode: string): string | null {
  if (mode === 'plan') {
    return '请先退出计划模式，再使用 /guided-goal。';
  }
  if (!isGoalModeSettingEnabled()) {
    return '目标模式已在设置中关闭（goalEnabled=false）。';
  }
  const state = peekGoalModeStateForThread(threadId);
  if (state?.enabled) {
    return `当前会话已有进行中的目标（${state.goal.id}），请先 /goal pause 或 /goal drop。`;
  }
  if (state?.goal?.status === 'paused') {
    return `当前会话有暂停的目标（${state.goal.id}），请先 /goal resume 或 /goal drop。`;
  }
  return null;
}

/**
 * /review 命令（OMP 编排）：解析目标（工作区 / 外部 checkout / PR）→ 只读采集 diff →
 * 构建审查编排提示（变更表 + diff + 分发指引 + reviewer 必守指令）→ 以隐藏模型文本派发一轮，
 * 由主代理用 TaskCreate 派发 reviewer 子代理。命令气泡保留原文，diff 提示不进入后续历史。
 */
function interceptReviewCommand(yunaWinId: string, threadId: string, args: string[]): IdeChatRpcResp {
  // info 审查耗时较长且会推送 done：忙碌中拒绝，避免打断进行中的轮次
  if (isThreadBusyIncludingAcp(threadId)) {
    return { ok: false, error: 'chat-in-flight' };
  }
  const target = parseReviewTargetArgs(args);
  const workspaceRoot = resolveThreadWorkspaceRoot(readSnapshot(), threadId, yunaWinId) ?? '';
  const commandText = target.pr ? `/review ${target.pr.raw}` : target.focus ? `/review ${target.focus}` : '/review';
  if (!workspaceRoot) {
    appendCompactCommandResult(yunaWinId, threadId, '当前会话没有工作区，无法审查。');
    return { ok: true };
  }
  void (async () => {
    let prepared: PreparedReviewCheckout | null = null;
    try {
      let reviewRoot = workspaceRoot;
      let baseShaForPr: string | undefined;
      if (target.pr) {
        prepared = await preparePrCheckout({ ref: target.pr });
        reviewRoot = prepared.root;
        baseShaForPr = prepared.baseSha;
      } else if (target.checkoutDir) {
        prepared = await resolveExternalCheckout({ dir: target.checkoutDir, sessionCwd: workspaceRoot });
        reviewRoot = prepared.root;
      }
      const collected =
        target.pr && baseShaForPr
          ? await collectPrDiff({ root: reviewRoot, baseSha: baseShaForPr })
          : await collectWorkspaceDiff(reviewRoot);
      if (collected.failed) {
        appendCompactCommandResult(yunaWinId, threadId, '无法读取审查目标改动（git 执行失败）。');
        return;
      }
      const snapshot = parseUnifiedDiff(collected.diff);
      if (snapshot.files.length === 0) {
        appendCompactCommandResult(yunaWinId, threadId, '审查目标没有可审查的改动。');
        return;
      }
      const orchestrationPrompt = buildReviewOrchestrationPrompt({
        files: snapshot.files,
        excluded: snapshot.excluded,
        agentCount: getRecommendedReviewAgentCount(snapshot),
        multiAgent: true,
        diffRaw: snapshot.rawDiff,
        modeLabel: target.pr
          ? `PR ${target.pr.raw}`
          : target.checkoutDir
            ? 'external checkout changes'
            : 'workspace changes',
        // info 本仓委派工具为 TaskCreate（tasks[].subagentType），覆盖上游 task 工具口径
        distributionToolHint:
          'Use the `TaskCreate` tool with a `tasks` array. Each task item MUST set `subagentType: "reviewer"` and a `prompt` containing the assigned files plus the reviewer instructions.',
        ...(target.focus ? { additionalInstructions: target.focus } : {}),
      });
      // info 编排提示仅本轮模型可见（ephemeral），命令气泡保留 /review 原文且不进入后续历史
      const dispatch = startChatSend(yunaWinId, {
        threadId,
        text: commandText,
        modelText: orchestrationPrompt,
        ephemeralModelText: true,
        suppressCommandIntercept: true,
      });
      if (!dispatch.ok) {
        appendCompactCommandResult(yunaWinId, threadId, `审查派发失败：${dispatch.error ?? '未知原因'}`);
      }
    } catch (error) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        `审查失败：${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      if (prepared) {
        await prepared.dispose();
      }
    }
  })();
  return { ok: true };
}

/**
 * side:true 文件命令接管：展开命令正文后走 /btw 侧路问答（不写入主会话历史）。
 * @param yunaWinId 发起窗口
 * @param threadId 会话线程
 * @param text 用户原始输入
 * @returns 是否已由侧路问答接管
 */
async function tryRunSideFileCommand(
  yunaWinId: string,
  threadId: string,
  text: string,
): Promise<boolean> {
  const workspaceRoot = resolveThreadWorkspaceRoot(readSnapshot(), threadId, yunaWinId) ?? null;
  const side = await resolveSideCommandForSend(workspaceRoot, text);
  if (!side) {
    return false;
  }
  void runBtwQuestion({
    threadId,
    modelId: readIdeThreadModelOverride(threadId) || undefined,
    question: side.question,
  }).then((result) => {
    pushIdeChatEvent(yunaWinId, {
      type: 'agent_ui_hint',
      threadId,
      ok: result.ok,
      message: result.ok
        ? `BTW：${result.answer ?? ''}`
        : `侧路提问失败：${result.error ?? '未知原因'}`,
      // info 结果回填所需定位信息（不写入主会话历史）
      ...(result.turnId ? { sideTurnId: result.turnId } : {}),
      ...(result.turnId ? { sideCommand: side.slash } : {}),
      ...(result.cancelled ? { sideCancelled: true } : {}),
    });
  });
  return true;
}

/**
 * 面板对话：按工作目录创建独立线程，返回供侧栏桥使用的会话键
 * @param input 工作目录、标题、可选发起窗口
 * @returns 会话键（= 线程 id）
 */
export async function createPanelChatThread(input: {
  cwd: string;
  title: string;
  yunaWinId?: string;
  resume?: string;
}): Promise<{ sessionKey: string }> {
  const snapshot = readSnapshot();
  // info 恢复历史会话：命中已有线程则直接复用，不新建
  if (input.resume) {
    const existing = snapshot.threads.find((item) => item.id === input.resume);
    if (existing) {
      setThreadSurfaceOrigin(existing.id, null);
      return { sessionKey: existing.id };
    }
  }
  const now = Date.now();
  const thread: IdeChatThread = {
    id: `thread-${now}-${randomUUID().slice(0, 6)}`,
    title: input.title.slice(0, 200) || DEFAULT_THREAD_TITLE,
    createdAt: now,
    updatedAt: now,
    previewCount: 0,
    hasUserMessages: false,
    workspaceRoot: identityKeyForExplicitRoot(input.cwd),
  };
  snapshot.threads.unshift(thread);
  writeSnapshot(snapshot);
  setThreadSurfaceOrigin(thread.id, null);
  broadcastThreadsChanged({
    reason: 'created',
    threadId: thread.id,
    workspaceRoot: thread.workspaceRoot ?? null,
    sourceWinId: input.yunaWinId ?? 'browser-panel',
  });
  return { sessionKey: thread.id };
}

/**
 * 面板对话：列出指定工作区的历史线程（供侧栏历史会话）
 * @param cwd 工作区根
 * @returns 历史线程摘要（按更新时间倒序）
 */
export function listPanelThreads(cwd: string): Array<{
  id: string;
  title: string;
  modified: number;
  prompt: string;
}> {
  const snapshot = readSnapshot();
  const root = identityKeyForExplicitRoot(cwd);
  return snapshot.threads
    .filter((thread) => thread.hasUserMessages && thread.workspaceRoot === root)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((thread) => {
      const messages = snapshot.messages[thread.id] ?? [];
      const firstUser = messages.find((message) => message.role === 'user');
      return {
        id: thread.id,
        title: thread.title,
        modified: thread.updatedAt,
        prompt: firstUser ? firstUser.content.slice(0, 200) : '',
      };
    });
}

export function startChatSend(
  yunaWinId: string,
  payload: Record<string, unknown>,
): IdeChatRpcResp {
  const threadId = asString(payload.threadId);
  const text = asString(payload.text);
  // info Super Agent 委派轮：payload.osa === true 时把线程登记进暂停门豁免表，
  // info IDE 侧的全局暂停（用户点暂停）不再冻结 SA 派来的任务（语义按决策：IDE 不能暂停 SA）
  if (payload.osa === true && threadId) {
    agentPauseGate.exemptThread(threadId);
  }
  const collector = createTurnLatencyCollector({
    threadId: threadId || 'unknown',
    modelId: asString(payload.modelId) || '',
  });
  const entry = collector.stage('send.entry', { textChars: text.length });
  try {
    const result = startChatSendCore(yunaWinId, payload, collector);
    entry.end({ outcome: result.ok ? 'ok' : 'rejected' });
    return result;
  } catch (error) {
    entry.fail(error);
    throw error;
  }
}

function startChatSendCore(
  yunaWinId: string,
  payload: Record<string, unknown>,
  latency: TurnLatencyCollector,
): IdeChatRpcResp {
  const threadId = asString(payload.threadId);
  const text = asString(payload.text);
  // info creator 向导轮：text 允许为空，userNote 为模型真实轮次输入；
  // info 气泡文案经 bubbleText 透传供落库（渲染层乐观气泡同口径，不进入模型用户轮）
  const creatorRole = resolveCreatorBuiltinRole(payload);
  const creatorUserNote = creatorRole ? readCreatorUserNote(payload) : '';
  if (!threadId || (!text.trim() && !(creatorRole && creatorUserNote.trim()))) {
    return { ok: false, error: 'invalid-chat-send-payload' };
  }
  // info 特性信封解析：非法信封返回可区分错误（不落用户消息、不静默降级为 app）
  const featureEnvelope = extractFeatureTurnInput(payload);
  if (!featureEnvelope.ok) {
    return { ok: false, error: `invalid-feature-envelope:${featureEnvelope.error}` };
  }
  // info 用户显式发送即解除中止闸门：新轮起，自主续跑随用户消息恢复（含 /compact 等命令轮）
  clearAutoResumeFence(threadId);
  // info 内置斜杠命令统一走注册表解析：compact 支持 mode/focus，context 不接受参数，export 允许格式参数
  // info suppressCommandIntercept：编排派发时以命令原文作为可见气泡，但不再二次拦截（防递归）
  const builtinCommand =
    payload.suppressCommandIntercept === true ? null : resolveBuiltinSlashCommand(text);
  // info 参数策略拒绝：声明不接受参数的命令带参时回执用法并终止本轮回执
  if (builtinCommand?.rejection) {
    pushIdeChatEvent(yunaWinId, {
      type: 'agent_ui_hint',
      threadId,
      ok: false,
      message: builtinCommand.rejection.message,
    });
    return { ok: false, error: builtinCommand.rejection.code };
  }
  // info /guided-goal：命令气泡保持原文，模型仅见五要素访谈 SOP（经 modelText 隐藏注入）
  if (builtinCommand?.name === 'guided-goal') {
    const blockReason = resolveGuidedGoalBlockReason(threadId, asString(payload.mode));
    if (blockReason) {
      appendCompactCommandResult(yunaWinId, threadId, blockReason);
      return { ok: true };
    }
    payload.modelText = buildGuidedGoalModelText(builtinCommand.args.join(' '));
  }
  // info /review：主进程采集 diff 并并行审查（各模式统一，不进团队编排）
  if (builtinCommand?.name === 'review') {
    return interceptReviewCommand(yunaWinId, threadId, builtinCommand.args);
  }
  if (builtinCommand?.name === 'compact') {
    return interceptCompactCommand(
      yunaWinId,
      threadId,
      text,
      builtinCommand.args.join(' '),
    );
  }
  if (builtinCommand?.name === 'context' && builtinCommand.args.length === 0) {
    return interceptContextCommand(yunaWinId, threadId, text);
  }
  // info /dirs：以报告形式回显工作区目录（工作目录 + 附加目录）
  if (builtinCommand?.name === 'dirs') {
    return interceptDirsCommand(yunaWinId, threadId, text);
  }
  if (builtinCommand?.name === 'export') {
    const exportCommand = parseExportCommand(text);
    if (exportCommand) {
      return interceptExportCommand(yunaWinId, threadId, text, exportCommand);
    }
  }
  if (builtinCommand?.name === 'share' && builtinCommand.args.length === 0) {
    return interceptShareCommand(yunaWinId, threadId, text);
  }
  if (builtinCommand?.name === 'speak' && builtinCommand.args.length === 0) {
    return interceptSpeakCommand(yunaWinId, threadId, text);
  }
  if (builtinCommand?.name === 'transcribe') {
    return interceptTranscribeCommand(yunaWinId, threadId, text, builtinCommand.args);
  }
  // info /debugbundle：生成运行时调试包（事件/耗时/用量）
  if (builtinCommand?.name === 'debugbundle' && builtinCommand.args.length === 0) {
    return interceptDebugBundleCommand(yunaWinId, threadId, text);
  }
  // info /rewind：回退会话到指定消息（序号 1 起或消息 id）
  if (builtinCommand?.name === 'rewind') {
    const raw = builtinCommand.args[0] ?? '';
    const historyForRewind = readSnapshot().messages[threadId] ?? [];
    const targetId = /^\d+$/.test(raw)
      ? historyForRewind[Number(raw) - 1]?.id
      : raw.trim();
    if (!targetId) {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        '用法：/rewind <消息序号|消息 id>（序号从 1 开始）',
      );
      return { ok: false, error: 'rewind-target-missing' };
    }
    void rewindThreadToMessage(threadId, targetId).then((result) => {
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        result.ok ? `已回退：${result.report ?? ''}` : `回退失败：${result.error ?? 'unknown'}`,
      );
    });
    return { ok: true };
  }
  // info /btw：侧路提问（不写入主会话历史；结果以轻提示返回）
  if (builtinCommand?.name === 'btw') {
    const question = builtinCommand.args.join(' ').trim();
    if (!question) {
      pushIdeChatEvent(yunaWinId, {
        type: 'agent_ui_hint',
        threadId,
        ok: false,
        message: '用法：/btw <问题>（侧路问答，不写入主会话）',
      });
      return { ok: false, error: 'btw-question-missing' };
    }
    void runBtwQuestion({
      threadId,
      modelId: readIdeThreadModelOverride(threadId) || undefined,
      question,
    }).then((result) => {
      pushIdeChatEvent(yunaWinId, {
        type: 'agent_ui_hint',
        threadId,
        ok: result.ok,
        message: result.ok
          ? `BTW：${result.answer ?? ''}`
          : `侧路提问失败：${result.error ?? '未知原因'}`,
        ...(result.turnId ? { sideTurnId: result.turnId } : {}),
        ...(result.cancelled ? { sideCancelled: true } : {}),
      });
    });
    return { ok: true };
  }
  // info /pause /resume：进程级暂停门命令入口（不进 LLM 流，结果回写会话流）
  if (builtinCommand?.name === 'pause' || builtinCommand?.name === 'resume') {
    const result = handlePauseRpcAction(builtinCommand.name, { holder: yunaWinId });
    pushIdeChatEvent(yunaWinId, { type: 'agent_pause_state', ...result });
    appendCompactCommandResult(
      yunaWinId,
      threadId,
      result.ok
        ? result.paused
          ? `已暂停${result.activeHolds ? `（当前驻留 ${result.activeHolds} 个任务）` : ''}`
          : '已恢复'
        : `暂停操作失败：${result.error ?? '未知原因'}`,
    );
    return result;
  }
  // info /loop 主进程本地命令拦截：启动/停止/状态不进 LLM 流（结果经命令结果落库通道回写会话流）
  if (builtinCommand?.name === 'loop') {
    return interceptLoopCommand(yunaWinId, threadId, text);
  }
  // info /cleanse 主进程本地命令拦截：触发清理修复循环（不进 LLM 流，进度/报告经事件通道推送）
  if (builtinCommand?.name === 'cleanse') {
    return interceptCleanseCommand(yunaWinId, threadId, text);
  }
  // info /goal 内置命令拦截：主进程直执行不进 LLM 流（异步处理，同步返回受理）
  if (isGoalCommandText(text)) {
    // info 计划模式与目标模式互斥（先退出计划模式再开启目标）
    if (asString(payload.mode) === 'plan') {
      appendCompactCommandResult(yunaWinId, threadId, '请先退出计划模式，再使用 /goal。');
      return { ok: true };
    }
    return interceptGoalCommand(yunaWinId, threadId, text);
  }
  // info cordis 插件命令分发：插件注册的 /slash 在发送入口拦截（handler 型直调回显，不进 LLM 流）
  const cordisSlashMatch = /^\/([\w][\w-]*)[ \t]*(.*)$/s.exec(text.trim());
  if (cordisSlashMatch && findCordisCommandBridge(threadId, cordisSlashMatch[1])) {
    return interceptCordisPluginCommand(yunaWinId, threadId, text, cordisSlashMatch[1], cordisSlashMatch[2].trim());
  }
  if (isThreadBusyIncludingAcp(threadId)) {
    // info 上轮 abort 语义的保守版：团队收尾窗口（delivering→onFinish 落库间）
    // info 拒绝并发 agent 轮，避免新轮写库与团队 onFinish 落库交错乱序
    return { ok: false, error: 'chat-in-flight' };
  }

  const snapshot = readSnapshot();
  const thread = snapshot.threads.find((t) => t.id === threadId);
  if (!thread) {
    return { ok: false, error: 'thread-not-found' };
  }
  // info /guided-goal 访谈态在通过忙碌门与线程校验后才登记（并发被拒不留下悬挂状态）；
  // info 访谈期间目标工具需对模型可见（访谈以 goal create 收口）
  if (builtinCommand?.name === 'guided-goal') {
    startGuidedGoalInterview(threadId);
  }

  // info 终端域 claude/opencode 分流到 yuna ACP：会话复用 threadId，用户消息与事件由 ACP 层承载；
  // info resident / 非终端 / 缺失 mode 保持原 ide 轮次（行为不变）
  const terminalRoute = resolveTerminalChatRoute(
    featureEnvelope.value.featureType,
    featureEnvelope.value.featureContext,
  );
  if (terminalRoute.engine === 'acp') {
    // info 记住派发窗口：队列出队等旁路派发时事件仍能回到发起窗口
    rememberThreadWin(threadId, yunaWinId);
    return startTerminalAcpChat({
      threadId,
      yunaWinId,
      mode: terminalRoute.mode,
      text: creatorRole && !text.trim() ? creatorUserNote : text,
      // info 终端 cwd 优先（信封），缺省回落到线程工作区根
      cwd:
        featureEnvelope.value.featureContext?.cwd ??
        resolveThreadWorkspaceRoot(snapshot, threadId, yunaWinId),
    });
  }

  // info 循环空闲提交采纳：armed 首个体 / paused 后下一条消息成为新循环体并恢复运行；
  // info 斜杠命令不作为循环体（命令自身语义优先）
  if (!builtinCommand) {
    const loopAdoption = adoptLoopBody(threadId, text);
    if (loopAdoption.adopted) {
      pushIdeChatEvent(yunaWinId, {
        type: 'loop_state',
        threadId,
        status: 'running',
        round: loopAdoption.round,
        ...(loopAdoption.maxRounds !== undefined ? { maxRounds: loopAdoption.maxRounds } : {}),
      });
    }
  }

  // info 落库门
  // info 用户消息先行落库（渲染层已乐观展示，此处保证存储权威；parts 随行持久化）
  const history = snapshot.messages[threadId] ?? [];
  const userVisible =
    creatorRole && !text.trim()
      ? asString(payload.bubbleText).trim() || creatorUserNote
      : text;
  const userId = createIdeChatMessageId('user');
  const dshRequestId = asString(payload.dshRequestId).trim();
  history.push({
    id: userId,
    ...(dshRequestId ? { dshRequestId } : {}),
    role: 'user',
    content: userVisible,
    ...(asParts(payload.parts) ? { parts: asParts(payload.parts) } : {}),
  });
  // info 模型专用文本（可选）：可见文本仍落气泡/标题，模型回放字节写入 modelContentByMessage
  // info ephemeralModelText：仅本轮模型可见的注入（如审查编排大 diff），不写入回放快照避免污染后续历史
  const modelText = asString(payload.modelText).trim();
  if (modelText.length > 0 && payload.ephemeralModelText !== true) {
    snapshot.modelContentByMessage = {
      ...(snapshot.modelContentByMessage ?? {}),
      [userId]: modelText,
    };
  }
  snapshot.messages[threadId] = history;
  thread.updatedAt = Date.now();
  // info 插件事件：用户消息进入待处理收件箱广播（官方 `agent/inbox/inserted` `{ message }` 载荷；
  // info 官方载荷 message 为 UserMessage 形状，宿主投影 role/id/content 最小面）
  emitCordisAgentInboxInserted({
    threadId,
    ...(thread.workspaceRoot ? { cwd: thread.workspaceRoot } : {}),
    message: {
      id: userId,
      role: 'user',
      content: [{ type: 'text', text: userVisible }],
      source: { kind: 'user' },
    },
  });
  // info 用户消息落库即置位（列表构建实时扫描语义）：收尾置位存在中止/空产出缺口，
  // info 导致侧栏 hasUserMessages 过滤把活动线程整行丢掉
  thread.hasUserMessages = true;
  // info 首条消息落库即播种标题（中断轮不再丢标题；onFinish 命名分支自然跳过）
  maybeSeedThreadTitle(
    snapshot,
    yunaWinId,
    threadId,
    userVisible,
    asString(payload.modelId) || undefined,
  );
  const persistUserStage = latency.stage('send.persistUser', {
    historyMessages: history.length,
    userChars: userVisible.length,
  });
  try {
    writeSnapshot(snapshot);
    // info 统一 append 入口：用户消息镜像到磁盘 JSONL
    appendSessionEntry(threadId);
    persistUserStage.end();
  } catch (error) {
    persistUserStage.fail(error);
    throw error;
  }

  const dispatchStage = latency.stage('send.dispatch', {
    mode: asString(payload.mode) || 'agent',
  });
  try {
    const result = dispatchTurn(
      yunaWinId,
      threadId,
      creatorRole && !text.trim() ? creatorUserNote : text,
      payload,
      featureEnvelope.value,
      latency,
    );
    dispatchStage.end();
    return result;
  } catch (error) {
    dispatchStage.fail(error);
    throw error;
  }
}

/** plan markdown 文件存储目录（userData/async-plans） */
const getPlanDir = (): string => path.join(app.getPath('userData'), 'yuna-plans');

/** composer 附件大小上限（8MB） */
const COMPOSER_ATTACH_MAX_BYTES = 8 * 1024 * 1024;

/** plan 虚拟路径前缀（渲染层 relPath 约定，与真实文件目录映射） */
const PLAN_RELPATH_PREFIX = '.yuna/plans/';

/** 读取焦点线程（按窗口隔离；无窗口身份或该窗口未选择时回退全局） */
function readCurrentId(snapshot: IdeChatSnapshot, yunaWinId: string): string | null {
  if (yunaWinId && yunaWinId in snapshot.currentIdByWin) {
    return snapshot.currentIdByWin[yunaWinId] ?? null;
  }
  return snapshot.currentId;
}

/** 写入焦点线程（按窗口隔离；无窗口身份时写全局） */
function writeCurrentId(
  snapshot: IdeChatSnapshot,
  yunaWinId: string,
  threadId: string | null,
): void {
  if (yunaWinId) {
    snapshot.currentIdByWin[yunaWinId] = threadId;
    return;
  }
  snapshot.currentId = threadId;
}

/** 校验工作区 path 是否为真实存在的目录（不存在或非目录均判无效） */
function isValidWorkspaceDir(p: string): boolean {
  try {
    return existsSync(p) && statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** 身份键前缀集合（与 workspaceSnapshot 三形态一致） */
const IDENTITY_PREFIXES = ['folder:', 'untitled:', 'file:'] as const;

/** 判断给定值为身份键形态（folder:/untitled:/file: 前缀） */
function isIdentityKey(v: string): boolean {
  return IDENTITY_PREFIXES.some((p) => v.startsWith(p));
}

/**
 * 请求路径 → 身份键解析（设计文档 3.4：主进程负责映射，渲染层传路径不变）：
 * 路径归一后与当前身份键的路径部分一致 → 当前身份键（untitled/file 态线程可被路径查询命中）；
 * 否则按 folder 键兜底（独立打开的其它历史项目）。
 */
function identityKeyForPath(snapshotRoot: string | null, identity: string | null, p: string): string {
  const norm = path.resolve(p).replace(/\\/g, '/').toLowerCase();
  if (
    identity &&
    snapshotRoot &&
    path.resolve(snapshotRoot).replace(/\\/g, '/').toLowerCase() === norm
  ) {
    return identity;
  }
  return `folder:${norm}`;
}

/** 从 .yuna-workspace 描述符读取主项目根（folders[0]）；读取/解析失败或主根非目录返回 undefined */
function readWorkspaceFileMainRoot(configPath: string): string | undefined {
  try {
    const parsed = parseWorkspaceFileContent(readFileSync(configPath, 'utf-8'), configPath);
    if (!parsed.ok || !isValidWorkspaceDir(parsed.mainRoot)) {
      return undefined;
    }
    return parsed.mainRoot;
  } catch {
    return undefined;
  }
}

/**
 * 身份键 → 工作区实际根路径（供文件系统消费方还原路径，如工具沙箱/记忆抽取）：
 * folder: 与存量裸路径剥离前缀直通；untitled:/file: 指向 .yuna-workspace 描述符文件，
 * 需解析描述符取主项目根（folders[0]）——直接返回描述符文件路径会让工具沙箱与系统提示
 * 把描述符当项目根（相对路径 ENOENT、绝对路径判「outside the workspace」）。
 * 描述符不可用时返回 undefined，由调用方回退当前全局根。
 */
function workspaceRootFromIdentity(identity: string | null | undefined): string | undefined {
  if (!identity) {
    return undefined;
  }
  if (!isIdentityKey(identity)) {
    // info 存量裸路径直通
    return identity;
  }
  const stripped = identity.slice(identity.indexOf(':') + 1);
  if (!stripped) {
    return undefined;
  }
  // info untitled:/file: 指向组合工作区描述符文件，主根为描述符 folders[0]
  if (
    (identity.startsWith('untitled:') || identity.startsWith('file:')) &&
    stripped.toLowerCase().endsWith(WORKSPACE_FILE_EXT)
  ) {
    return readWorkspaceFileMainRoot(stripped);
  }
  return path.resolve(stripped);
}

/** 工作区根等价比较（兼容两种形态：身份键 folder:/untitled:/file: 前缀精确比较；存量裸路径归一比较） */
function workspaceRootsEqual(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b) {
    return false;
  }
  // info 身份键形态：前缀一致且前缀后部分归一相等（键本身已归一，无需再 resolve）
  const aKey = isIdentityKey(a) ? a : null;
  const bKey = isIdentityKey(b) ? b : null;
  if (aKey && bKey) {
    return aKey === bKey;
  }
  // info 存量兼容：裸路径 ↔ folder 身份键（folder:<normRootKey(路径)> 等价于旧路径归一比较）
  const normalize = (v: string): string => {
    const stripped = v.startsWith('folder:')
      ? v.slice('folder:'.length)
      : v;
    return path.resolve(stripped).replace(/\\/g, '/').toLowerCase();
  };
  return normalize(a) === normalize(b);
}

/** 外部显式作用域根 → folder 身份键（嵌入抽屉专用：不依赖窗口根登记，互不串区） */
function identityKeyForExplicitRoot(root: string): string {
  return `folder:${path.resolve(root).replace(/\\/g, '/').toLowerCase()}`;
}

/** 按归属工作区过滤线程（身份键或存量裸路径；无根时段线程归 null scope） */
function threadsForWorkspaceRoot(
  snapshot: IdeChatSnapshot,
  root: string | null
): IdeChatThread[] {
  if (!root) {
    // info 侧边对话线程带 parentThreadId，不属于任何主会话列表归属
    // info 桌宠专属线程归独立工作区，不进入普通无根会话列表
    return snapshot.threads.filter(
      (t) => !t.workspaceRoot && !t.parentThreadId && !isPetChatThreadId(t.id)
    );
  }
  return snapshot.threads.filter((t) => workspaceRootsEqual(t.workspaceRoot, root) && !t.parentThreadId);
}

/** assistant 结构化 payload 拍平为展示文本（非结构化内容原样返回） */
function flattenAssistantEntryText(raw: string): string {
  return flattenStructuredAssistantText(raw) || raw;
}

/** 对话行（角色 + 已拍平文本） */
interface DigestDialogLine {
  /** 消息角色 */
  role: 'user' | 'assistant';
  /** 已拍平正文 */
  text: string;
}

/** 取最近 maxTurns 轮对话行并截断到 8k 字符（从尾部回退累积，超长丢弃更早轮次） */
function buildDigestLines(dialog: readonly DigestDialogLine[], maxTurns: number): string[] {
  const recent = dialog.slice(-maxTurns * 2);
  const MAX_CHARS = 8000;
  const lines: string[] = [];
  let used = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const item = recent[i]!;
    const line = `${item.role === 'user' ? '用户' : '助手'}：${item.text}`;
    if (used + line.length > MAX_CHARS) {
      break;
    }
    lines.unshift(line);
    used += line.length;
  }
  return lines;
}

/** 采集父线程最近 N 轮（默认 6 轮）用户/助手消息文本，作为侧边对话起始上下文摘要 */
async function collectRecentTurnsDigest(threadId: string, maxTurns = 6): Promise<string> {
  // info 摘要优先取当前快照消息（与 UI 展示同口径），避免多轮后 JSONL 读盘/缓存滞后导致误判无内容
  const snapshot = readSnapshot();
  const snapshotDialog: DigestDialogLine[] = (snapshot.messages[threadId] ?? [])
    .filter(
      (message): message is IdeChatMessage =>
        (message.role === 'user' || message.role === 'assistant') &&
        typeof message.content === 'string' &&
        message.content.trim() !== '',
    )
    .map((message) => ({
      role: message.role,
      // info assistant 结构化 payload 拍平为纯文本，避免摘要泄漏传输层 JSON
      text: message.role === 'assistant' ? flattenAssistantEntryText(message.content) : message.content,
    }));
  if (snapshotDialog.length > 0) {
    return buildDigestLines(snapshotDialog, maxTurns).join('\n');
  }

  const ctx = sessionStoreContext(threadId);
  if (!ctx) {
    return '';
  }
  const file = sessionFilePath({ root: ctx.root, workspaceKey: ctx.meta.workspaceKey, threadId });
  // info 快照无消息时回退会话文件：先同步未落盘消息，再从 JSONL 读历史（与 fork 相同通路）
  try {
    await syncSnapshotToJsonl({
      root: ctx.root,
      meta: ctx.meta,
      threadId,
      messages: (snapshot.messages[threadId] ?? []) as readonly SessionStoreMessage[],
    });
  } catch (error) {
    aiLogger.warn(`[ide-chat] 侧边对话创建前父线程同步失败: ${error instanceof Error ? error.message : String(error)}`);
  }
  const entries = await readSessionEntries(file);
  // info 取最近 2*maxTurns 条 user/assistant 文本（其余事件类型忽略；窄化到 MessageEntry 再取角色与正文）
  const dialog: DigestDialogLine[] = entries
    .filter(
      (e): e is MessageEntry =>
        e.kind === 'message' &&
        (e.role === 'user' || e.role === 'assistant') &&
        typeof e.content === 'string' &&
        e.content.trim() !== '',
    )
    .map((entry) => ({
      role: entry.role as 'user' | 'assistant',
      text: entry.role === 'assistant' ? flattenAssistantEntryText(entry.content) : entry.content,
    }));
  return buildDigestLines(dialog, maxTurns).join('\n');
}

/** 组装侧边对话首条上下文正文（最近进展摘要 + 选中内容；两者皆空返回空串） */
function buildSideContextContent(digest: string, selectedText: string): string {
  const sections: string[] = [];
  if (digest.trim()) {
    sections.push(`以下是主对话最近进展，供参考：\n${digest}`);
  }
  if (selectedText.trim()) {
    sections.push(`主对话选中内容：\n${selectedText}`);
  }
  return sections.join('\n\n');
}

/** 计算线程删除后的焦点回退目标（同归属工作区首个其它线程；无可回退线程时为 null） */
function fallbackThreadIdAfterDelete(
  snapshot: IdeChatSnapshot,
  deletedThreadId: string,
  deletedRoot: string | null
): string | null {
  return (
    threadsForWorkspaceRoot(snapshot, deletedRoot).find((t) => t.id !== deletedThreadId)?.id ?? null
  );
}

/**
 * 解析作用域内焦点线程：窗口焦点线程仍归属当前工作区时保持；
 * 本窗口已登记过焦点但失效（会话被删/切走工作区）时回退该工作区首个线程；
 * 本窗口从未登记过焦点时返回 null —— 不代选。
 *
 * 不代选的原因：多窗口共享同一工作区时 scoped 列表完全一致（按 updatedAt 排序），
 * 代选会把「从未登记焦点」的窗口指向另一窗口刚活跃的会话；该窗口随后采纳此值、
 * 且点击该会话时因 alreadyCurrentThread 跳过 threads:select，形成永久闭环，
 * 表现为「在 A 会话输入，消息实际发往 B 会话」。
 */
function resolveScopedCurrentId(
  snapshot: IdeChatSnapshot,
  yunaWinId: string,
  scoped: IdeChatThread[]
): string | null {
  const focusedId = readCurrentId(snapshot, yunaWinId);
  if (focusedId && scoped.some((t) => t.id === focusedId)) {
    return focusedId;
  }
  // info 无窗口身份（存量调用）保持原回退语义
  if (!yunaWinId) {
    return scoped[0]?.id ?? null;
  }
  // info 本窗口从未登记焦点：不替窗口挑选会话，交由渲染层以用户实际选择为准
  if (!(yunaWinId in snapshot.currentIdByWin)) {
    return null;
  }
  return scoped[0]?.id ?? null;
}

// info 侧栏摘要批量让出阈值：批量 diff 扫描时定期让出事件循环，防窗口拖动卡顿
const THREAD_SUMMARIZE_BATCH = 8;
const THREAD_CACHED_ROW_BATCH = 64;

/** 事件循环让出（setImmediate 一次） */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 侧栏轻量行（不扫 diff；形状与渲染层 ThreadInfo 一致） */
type ThreadSidebarLightRow = {
  id: string;
  title: string;
  updatedAt: number;
  createdAt: number;
  previewCount: number;
  hasUserMessages: boolean;
  isAwaitingReply: boolean;
  isToday: boolean;
  tokenUsage?: { totalInput: number; totalOutput: number };
  fileStateCount: number;
  /** 是否置顶（置顶行排在列表中其余会话之前） */
  pinned: boolean;
  /** 线程级模型覆盖（缺省表示全局默认模型） */
  modelId?: string;
  /** DSH agentPreset 摘要投影。 */
  dshAgentPreset?: string;
  /** fork 来源父会话 id（普通会话缺省；列表 Fork 徽标数据源） */
  forkedFromThreadId?: string;
  /** 末轮状态（中断/错误/中止；列表状态徽标数据源，无状态缺省） */
  turnStatus?: ThreadTurnStatus;
};

/** 侧栏摘要行（轻量行 + diff 统计 + 副标题） */
type ThreadSidebarDetailRow = ThreadSidebarLightRow & ThreadRowSummaryShape;

/** ThreadRowSummary 的本地别名（避免值导入类型） */
type ThreadRowSummaryShape = import('./threadListSummary').ThreadRowSummary;

/** 解析渲染层线程版本参数（空/畸形返回 null → 全量重算） */
function parseRequestedThreadVersions(rawVersions: unknown): Map<string, ThreadVersionHint> | null {
  return parseThreadVersionHints(rawVersions);
}

/** 线程行版本计算所需的快照上下文 */
type ThreadVersionContext = {
  messagesByThread: Record<string, IdeChatMessage[] | undefined>;
  pinnedIds: ReadonlySet<string>;
};

/** 计算当前快照下各线程行版本（按传入线程顺序返回，供列表与详情共用） */
function computeRowVersions(
  threads: readonly IdeChatThread[],
  context: ThreadVersionContext,
): Map<string, string> {
  const versions = new Map<string, string>();
  for (const thread of threads) {
    const messages = context.messagesByThread[thread.id] ?? [];
    versions.set(
      thread.id,
      computeThreadRowVersion({
        id: thread.id,
        updatedAt: thread.updatedAt,
        title: thread.title,
        modelId: thread.modelId,
        hasUserMessages: thread.hasUserMessages,
        tokenUsage: thread.tokenUsage,
        fileStateCount: thread.fileStates ? Object.keys(thread.fileStates).length : 0,
        pinned: context.pinnedIds.has(thread.id),
        // info 末轮状态参与版本，状态切换时增量列表才能回传该行
        turnStatus: deriveThreadTurnStatus(messages, interruptedBootThreads.has(thread.id)),
        messages,
      }),
    );
  }
  return versions;
}

/** 将版本映射转换为按传入顺序的列表版本口令 */
function toListVersionRows(
  threads: readonly IdeChatThread[],
  versions: ReadonlyMap<string, string>,
): Array<{ id: string; version: string }> {
  return threads.map((thread) => ({ id: thread.id, version: versions.get(thread.id) ?? '' }));
}

/** 仅抽取指定线程的版本映射（增量响应只回传变化行版本） */
function pickVersions(
  threads: readonly IdeChatThread[],
  versions: ReadonlyMap<string, string>,
): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const thread of threads) {
    const version = versions.get(thread.id);
    if (version) {
      picked[thread.id] = version;
    }
  }
  return picked;
}

/** 计算提示中已消失的线程 id（增量响应供渲染层删行） */
function collectRemovedIds(
  hints: Map<string, ThreadVersionHint> | null,
  versions: ReadonlyMap<string, string>,
): string[] {
  if (!hints) {
    return [];
  }
  const removed: string[] = [];
  for (const id of hints.keys()) {
    if (!versions.has(id)) {
      removed.push(id);
    }
  }
  return removed;
}

/** 构建侧栏轻量行（单遍轻扫描：只看角色与非空判定，不解析内容） */
function buildThreadSidebarLightRow(
  t: IdeChatThread,
  messages: IdeChatMessage[],
  now: number
): ThreadSidebarLightRow {
  let previewCount = 0;
  let hasUserMessages = false;
  let lastVisibleRole: 'user' | 'assistant' | null = null;
  for (const message of messages) {
    previewCount += 1;
    // info 语音讨论 Brief 卡片：视为有内容但不算等待回复的用户轮次
    if (isIdeVoiceBriefMessage(message)) {
      hasUserMessages = true;
      continue;
    }
    if (message.role === 'user' && !hasUserMessages && /\S/.test(message.content)) {
      hasUserMessages = true;
    }
    lastVisibleRole = message.role;
  }
  const tu = t.tokenUsage;
  // info 末轮状态按真实消息终态推导，启动期中断恢复标记用于区分中断与普通错误
  const turnStatus = deriveThreadTurnStatus(messages, interruptedBootThreads.has(t.id));
  return {
    id: t.id,
    title: t.title,
    updatedAt: t.updatedAt,
    createdAt: t.createdAt,
    previewCount,
    hasUserMessages,
    isAwaitingReply: lastVisibleRole === 'user',
    isToday: isTimestampToday(t.updatedAt, now),
    // info 快照 tokenUsage(inputTokens/outputTokens) 映射为渲染层形状(totalInput/totalOutput)
    ...(tu
      ? { tokenUsage: { totalInput: tu.inputTokens, totalOutput: tu.outputTokens } }
      : {}),
    fileStateCount: t.fileStates ? Object.keys(t.fileStates).length : 0,
    // info 置顶标记由列表入口按持久化置顶集合覆盖
    pinned: false,
    // info 线程级模型覆盖透传，供模型选择器随线程显示
    ...(t.modelId ? { modelId: t.modelId } : {}),
    ...(t.dshAgentPreset ? { dshAgentPreset: t.dshAgentPreset } : {}),
    // info fork 来源父会话透传，供列表 Fork 徽标与父标题提示
    ...(t.parentSessionId ? { forkedFromThreadId: t.parentSessionId } : {}),
    // info 末轮状态透传，供列表状态徽标；无状态不写字段
    ...(turnStatus ? { turnStatus } : {}),
  };
}

/** 构建侧栏摘要行（轻量行 + 带缓存摘要；cacheHit 供批量让出判定） */
function buildThreadSidebarRow(
  t: IdeChatThread,
  messages: IdeChatMessage[],
  now: number
): { row: ThreadSidebarDetailRow; cacheHit: boolean } {
  const light = buildThreadSidebarLightRow(t, messages, now);
  const { summary, cacheHit } = summarizeThreadForSidebarWithMeta({
    id: t.id,
    messages,
  });
  return { cacheHit, row: { ...light, ...summary } };
}

/**
 * 命名导出入口：直接分发 action（不依赖 BrowserWindow 与 HTTP 信封）
 * @param action action 名
 * @param args 参数元组
 * @param yunaWinId 发起窗口 id（无窗口场景可为空串）
 */
export async function runChatRpcAction(
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<IdeChatRpcResp> {
  // info 首次进入注入 history 数据源（惰性；模块加载期零副作用）
  ensureHistoryProviderWired();
  return dispatchChatRpcAction(action, Array.isArray(args) ? args : [], yunaWinId);
}

/** /ide/chat/rpc 入口：IDE 内置 agent 线程管理与流式对话派发 */
export default async function (props: Props): Promise<IdeChatRpcResp> {
  // info 首次进入注入 history 数据源（惰性；模块加载期零副作用）
  ensureHistoryProviderWired();
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = asString(body.action);
  const yunaWinId = asString(body.yunaWinId);
  const args = Array.isArray(body.args) ? body.args : [];

  return dispatchChatRpcAction(action, args, yunaWinId);
}

/** 慢 action 告警阈值（毫秒）：超过该值的 RPC 调用写入结构化告警日志 */
const SLOW_CHAT_RPC_ACTION_MS = 2000;

/** 从 action 入参提取线程 id（用于日志定位） */
function readThreadIdFromActionArgs(args: unknown[]): string {
  const first = args[0];
  if (typeof first === 'string' && first.length > 0) {
    return first;
  }
  if (typeof first === 'object' && first !== null) {
    const record = first as Record<string, unknown>;
    if (typeof record.threadId === 'string' && record.threadId.length > 0) {
      return record.threadId;
    }
  }
  return 'unknown';
}

/** action 分发入口：统一耗时观测，慢调用写入结构化告警日志 */
async function dispatchChatRpcAction(
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<IdeChatRpcResp> {
  const startedAt = performance.now();
  try {
    return await executeChatRpcAction(action, args, yunaWinId);
  } finally {
    const elapsedMs = performance.now() - startedAt;
    if (elapsedMs >= SLOW_CHAT_RPC_ACTION_MS) {
      aiLogger.warn(
        `[ideChat] slow rpc action=${action} elapsedMs=${Math.round(elapsedMs)} thread=${readThreadIdFromActionArgs(args)}`,
      );
    }
  }
}

/** action 分发实现（HTTP 入口与命名导出共用） */
async function executeChatRpcAction(
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<IdeChatRpcResp> {
  switch (action) {
    // info 线程列表（轻量；焦点线程按窗口隔离；不扫 diff，摘要由 listDetails 异步补齐）
    // info 按当前工作区根过滤（threads:list 的 sender scope 语义）
    case 'threads:listLight': {
      const snapshot = readSnapshot();
      const now = Date.now();
      // info 按当前工作区身份键过滤（untitled/file 态线程归属身份键，裸 root 查不到）
      // info 身份按调用窗口解析（窗口级工作区隔离：editor 窗口列自身项目的会话）
      const scoped = threadsForWorkspaceRoot(snapshot, readIdeIdentityForWindow(yunaWinId) ?? readIdeRootForWindow(yunaWinId));
      // info 拉取时对账：侧栏可见线程中的孤儿条目收敛（仅可疑状态做活跃判定，纯内存零 IO）
      reconcileStaleAgentSession(snapshot, yunaWinId, scoped.map((t) => t.id));
      // info 置顶只看列表展示：焦点回退仍按原始顺序，避免置顶改变当前会话语义
      const pinnedIds = new Set(loadPinnedSessionIds());
      const ordered = sortPinnedFirst(scoped, pinnedIds);
      const versions = computeRowVersions(ordered, {
        messagesByThread: snapshot.messages,
        pinnedIds,
      });
      const listVersion = computeThreadListVersion(toListVersionRows(ordered, versions));
      const hints = parseRequestedThreadVersions(argAt(args, 0));
      const changed = hints
        ? ordered.filter(
            (t) => !isThreadVersionUnchanged(hints.get(t.id), versions.get(t.id) ?? '', t.updatedAt),
          )
        : ordered;
      const threads = changed.map((t) => ({
        ...buildThreadSidebarLightRow(t, snapshot.messages[t.id] ?? [], now),
        pinned: pinnedIds.has(t.id),
      }));
      const focusedId = resolveScopedCurrentId(snapshot, yunaWinId, ordered);
      const base = {
        ok: true,
        threads,
        currentId: focusedId,
        listVersion,
        versions: hints ? pickVersions(changed, versions) : Object.fromEntries(versions),
      };
      if (!hints) {
        return base;
      }
      return {
        ...base,
        incremental: true,
        order: ordered.map((t) => t.id),
        removedIds: collectRemovedIds(hints, versions),
      };
    }
    // info 线程详情（按渲染层版本指纹增量重算摘要；签名命中走 LRU 缓存）
    case 'threads:listDetails': {
      const snapshot = readSnapshot();
      const now = Date.now();
      // info 与 listLight 同口径按当前工作区身份键过滤；摘要缓存按全量清理防其他工作区命中抖动
      // info 身份按调用窗口解析（窗口级工作区隔离）
      const raw = threadsForWorkspaceRoot(snapshot, readIdeIdentityForWindow(yunaWinId) ?? readIdeRootForWindow(yunaWinId));
      const pinnedIds = new Set(loadPinnedSessionIds());
      const ordered = sortPinnedFirst(raw, pinnedIds);
      const versions = computeRowVersions(ordered, {
        messagesByThread: snapshot.messages,
        pinnedIds,
      });
      const requestedVersions = parseRequestedThreadVersions(argAt(args, 0));
      const threads: ThreadSidebarDetailRow[] = [];
      const changed: IdeChatThread[] = [];
      let cacheMissesSinceYield = 0;
      let rowsSinceYield = 0;
      for (const t of ordered) {
        const version = versions.get(t.id) ?? '';
        if (isThreadVersionUnchanged(requestedVersions?.get(t.id), version, t.updatedAt)) {
          continue;
        }
        const { row, cacheHit } = buildThreadSidebarRow(
          t,
          snapshot.messages[t.id] ?? [],
          now
        );
        changed.push(t);
        threads.push({ ...row, pinned: pinnedIds.has(t.id) });
        cacheMissesSinceYield += cacheHit ? 0 : 1;
        rowsSinceYield += 1;
        if (
          cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
          rowsSinceYield >= THREAD_CACHED_ROW_BATCH
        ) {
          cacheMissesSinceYield = 0;
          rowsSinceYield = 0;
          await yieldToEventLoop();
        }
      }
      // info 已删除线程的摘要缓存随列表刷新清理（全量清理防其他工作区缓存被误剪）
      pruneSummaryCache(new Set(snapshot.threads.map((t) => t.id)));
      return {
        ok: true,
        threads,
        currentId: resolveScopedCurrentId(snapshot, yunaWinId, raw),
        versions: pickVersions(changed, versions),
      };
    }
    // info 嵌入抽屉线程列表（显式作用域根；不读写窗口根与焦点，四入口各自隔离）
    case 'threads:listLightScoped': {
      const scopeRoot = asString(argAt(args, 0)).trim();
      if (!scopeRoot) {
        return { ok: false, error: 'invalid-scope-root' };
      }
      const snapshot = readSnapshot();
      const now = Date.now();
      const scoped = threadsForWorkspaceRoot(
        snapshot,
        identityKeyForExplicitRoot(scopeRoot),
      );
      const pinnedIds = new Set(loadPinnedSessionIds());
      const ordered = sortPinnedFirst(scoped, pinnedIds);
      const versions = computeRowVersions(ordered, {
        messagesByThread: snapshot.messages,
        pinnedIds,
      });
      const listVersion = computeThreadListVersion(toListVersionRows(ordered, versions));
      const hints = parseRequestedThreadVersions(argAt(args, 1));
      const changed = hints
        ? ordered.filter(
            (t) => !isThreadVersionUnchanged(hints.get(t.id), versions.get(t.id) ?? '', t.updatedAt),
          )
        : ordered;
      const threads = changed.map((t) => ({
        ...buildThreadSidebarLightRow(t, snapshot.messages[t.id] ?? [], now),
        pinned: pinnedIds.has(t.id),
      }));
      const base = {
        ok: true,
        threads,
        listVersion,
        versions: hints ? pickVersions(changed, versions) : Object.fromEntries(versions),
      };
      if (!hints) {
        return base;
      }
      return {
        ...base,
        incremental: true,
        order: ordered.map((t) => t.id),
        removedIds: collectRemovedIds(hints, versions),
      };
    }
    // info 嵌入抽屉线程详情（显式作用域根；摘要增量重算与全量列表同口径）
    case 'threads:listDetailsScoped': {
      const scopeRoot = asString(argAt(args, 0)).trim();
      if (!scopeRoot) {
        return { ok: false, error: 'invalid-scope-root' };
      }
      const snapshot = readSnapshot();
      const now = Date.now();
      const raw = threadsForWorkspaceRoot(
        snapshot,
        identityKeyForExplicitRoot(scopeRoot),
      );
      const pinnedIds = new Set(loadPinnedSessionIds());
      const ordered = sortPinnedFirst(raw, pinnedIds);
      const versions = computeRowVersions(ordered, {
        messagesByThread: snapshot.messages,
        pinnedIds,
      });
      const requestedVersions = parseRequestedThreadVersions(argAt(args, 1));
      const threads: ThreadSidebarDetailRow[] = [];
      const changed: IdeChatThread[] = [];
      let cacheMissesSinceYield = 0;
      let rowsSinceYield = 0;
      for (const t of ordered) {
        const version = versions.get(t.id) ?? '';
        if (isThreadVersionUnchanged(requestedVersions?.get(t.id), version, t.updatedAt)) {
          continue;
        }
        const { row, cacheHit } = buildThreadSidebarRow(
          t,
          snapshot.messages[t.id] ?? [],
          now
        );
        changed.push(t);
        threads.push({ ...row, pinned: pinnedIds.has(t.id) });
        cacheMissesSinceYield += cacheHit ? 0 : 1;
        rowsSinceYield += 1;
        if (
          cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
          rowsSinceYield >= THREAD_CACHED_ROW_BATCH
        ) {
          cacheMissesSinceYield = 0;
          rowsSinceYield = 0;
          await yieldToEventLoop();
        }
      }
      pruneSummaryCache(new Set(snapshot.threads.map((t) => t.id)));
      return { ok: true, threads, versions: pickVersions(changed, versions) };
    }
    // info agent 侧栏线程列表（按请求工作区 path 逐项过滤各自归属线程；listThreads(resolved) scope 语义）
    case 'threads:listAgentSidebar': {
      const snapshot = readSnapshot();
      const paths = Array.isArray(argAt(args, 0))
        ? (argAt(args, 0) as unknown[]).map((p) => asString(p)).filter((p) => p.length > 0)
        : [];
      // info 当前焦点线程（scope 校验：焦点不属于当前工作区时回退该工作区首个线程）；
      // info 按当前身份键过滤（untitled/file 态线程归属身份键，裸 root 查不到）
      const currentId = resolveScopedCurrentId(
        snapshot,
        yunaWinId,
        // info 焦点校验按调用窗口身份过滤（窗口级工作区隔离）
        threadsForWorkspaceRoot(snapshot, readIdeIdentityForWindow(yunaWinId) ?? readIdeRootForWindow(yunaWinId))
      );
      const now = Date.now();
      // info 当前挂载态（路径→身份键映射数据源；设计文档 3.4）：根与身份一律按调用窗口取——
      // info editor 窗口可能是 file/untitled 挂载（身份键非 folder 形态），用全局身份映射会查不到本窗口工作区的线程
      const snapIdentity = readIdeIdentityForWindow(yunaWinId);
      const snapWsRoot = readIdeRootForWindow(yunaWinId);
      const pinnedIds = new Set(loadPinnedSessionIds());
      const workspaces: Array<{
        requestedPath: string;
        resolvedPath: string | null;
        threads: ThreadSidebarDetailRow[];
        currentId: string | null;
        listVersion: string;
      }> = [];
      for (const p of paths) {
        // info 无效 path 回 null + 空列表（目录不存在/非目录不给任何线程）
        const resolvedPath = isValidWorkspaceDir(p) ? p : null;
        // info 请求路径 → 身份键映射：当前挂载 root 命中当前身份（untitled/file 态），
        // 其余路径按 folder 键兜底（独立打开的其它历史项目）
        const scoped = resolvedPath
          ? sortPinnedFirst(
              threadsForWorkspaceRoot(
                snapshot,
                identityKeyForPath(snapWsRoot, snapIdentity, resolvedPath)
              ),
              pinnedIds,
            )
          : [];
        const versions = computeRowVersions(scoped, {
          messagesByThread: snapshot.messages,
          pinnedIds,
        });
        const threads: ThreadSidebarDetailRow[] = [];
        let cacheMissesSinceYield = 0;
        let rowsSinceYield = 0;
        for (const t of scoped) {
          const { row, cacheHit } = buildThreadSidebarRow(
            t,
            snapshot.messages[t.id] ?? [],
            now
          );
          threads.push({ ...row, pinned: pinnedIds.has(t.id) });
          cacheMissesSinceYield += cacheHit ? 0 : 1;
          rowsSinceYield += 1;
          if (
            cacheMissesSinceYield >= THREAD_SUMMARIZE_BATCH ||
            rowsSinceYield >= THREAD_CACHED_ROW_BATCH
          ) {
            cacheMissesSinceYield = 0;
            rowsSinceYield = 0;
            await yieldToEventLoop();
          }
        }
        workspaces.push({
          requestedPath: p,
          resolvedPath,
          threads,
          currentId,
          listVersion: computeThreadListVersion(toListVersionRows(scoped, versions)),
        });
      }
      // info 摘要缓存按全量线程清理（防止过滤后误剪其他工作区条目引发重复重算）
      pruneSummaryCache(new Set(snapshot.threads.map((t) => t.id)));
      return { ok: true, workspaces };
    }
    // info 桌宠任务面板：跨工作区聚合全部会话 + 运行态标记（不依赖窗口身份）
    case 'threads:listAllGrouped': {
      const snapshot = readSnapshot();
      const groups = buildPetTaskGroups(
        // info 桌宠专属线程不进入任务面板（独立工作区）
        snapshot.threads
          .filter((t) => !isPetChatThreadId(t.id))
          .map((t) => ({
            id: t.id,
            title: t.title,
            workspaceRoot: t.workspaceRoot ?? null,
            updatedAt: t.updatedAt,
          })),
        getIdeRunningTurnSummaries(),
      );
      let runningCount = 0;
      for (const group of groups) {
        for (const row of group.threads) {
          if (row.running) {
            runningCount += 1;
          }
        }
      }
      return { ok: true, groups, runningCount, generatedAt: Date.now() };
    }
    // info 新建线程
    case 'threads:create': {
      const snapshot = readSnapshot();
      const now = Date.now();
      // info 可选建会根：终端入口传当前 cwd，不改全局工作区；
      // info 护栏：仅空根窗口登记（同根幂等/异根拒绝），防目录 cwd 覆盖窗口载体身份导致会话绑错身份键
      const createInput = argAt(args, 0);
      const createOptions = createInput && typeof createInput === 'object' && !Array.isArray(createInput)
        ? createInput as Record<string, unknown>
        : undefined;
      const requestedRoot = (typeof createInput === 'string' ? createInput : asString(createOptions?.root)).trim();
      const dshAgentPreset = asString(createOptions?.agentPreset).trim();
      if (requestedRoot) {
        registerWindowRootIfVacant(yunaWinId, requestedRoot);
      }
      const thread: IdeChatThread = {
        // info id 带时间戳后缀，避免同毫秒并发创建重复 id
        id: `thread-${now}-${randomUUID().slice(0, 6)}`,
        title: DEFAULT_THREAD_TITLE,
        createdAt: now,
        updatedAt: now,
        previewCount: 0,
        hasUserMessages: false,
        // info 建会时按调用窗口工作区派生身份（folder:/untitled:/file: 前缀，隔离数据边界）；
        // info 工作区调用窗口进行区分，editor 窗口建线程归属其项目，agent 窗口以窗口作用域为准
        workspaceRoot: readIdeIdentityForWindow(yunaWinId) ?? readIdeRootForWindow(yunaWinId),
        ...(dshAgentPreset ? { dshAgentPreset } : {}),
      };
      // info 新建前记录原焦点线程：新建即切换，切换前的旧会话维护须立即作废
      const previousThreadId = readCurrentId(snapshot, yunaWinId);
      snapshot.threads.unshift(thread);
      writeCurrentId(snapshot, yunaWinId, thread.id);
      writeSnapshot(snapshot);
      // info 切换焦点串行生效：作废切出线程维护，并清掉新 id 可能复用的旧调度器
      void applySessionIdleFocusChange(previousThreadId, thread.id);
      // info 新建后广播：其它窗口的侧栏分组据此补入新行
      broadcastThreadsChanged({
        reason: 'created',
        threadId: thread.id,
        workspaceRoot: thread.workspaceRoot ?? null,
        sourceWinId: yunaWinId,
      });
      return { ok: true, id: thread.id, title: thread.title };
    }
    // info 嵌入抽屉新建线程（显式作用域根；不登记窗口根、不写窗口焦点，四入口互不干扰）
    case 'threads:createScoped': {
      const scopeRoot = asString(argAt(args, 0)).trim();
      if (!scopeRoot) {
        return { ok: false, error: 'invalid-scope-root' };
      }
      const snapshot = readSnapshot();
      const now = Date.now();
      // info 来源表面取调用方窗口种类：Edge 独立浏览器窗口发起的线程固定登记来源，窗口事后关闭仍按 Edge 分流
      const originKind =
        getYunaWindowKindById(yunaWinId) === 'edgeBrowser' ? ('edgeBrowser' as const) : undefined;
      const thread: IdeChatThread = {
        id: `thread-${now}-${randomUUID().slice(0, 6)}`,
        title: DEFAULT_THREAD_TITLE,
        createdAt: now,
        updatedAt: now,
        previewCount: 0,
        hasUserMessages: false,
        workspaceRoot: identityKeyForExplicitRoot(scopeRoot),
        ...(originKind ? { originKind } : {}),
      };
      snapshot.threads.unshift(thread);
      writeSnapshot(snapshot);
      // info 运行时同步登记（同一进程内后续轮次直接可用；持久化字段供重启后回填）
      setThreadSurfaceOrigin(thread.id, originKind ?? null);
      // info 新建后广播：其它窗口的侧栏分组据此补入新行
      broadcastThreadsChanged({
        reason: 'created',
        threadId: thread.id,
        workspaceRoot: thread.workspaceRoot ?? null,
        sourceWinId: yunaWinId,
      });
      return { ok: true, id: thread.id, title: thread.title };
    }
    // info 新建侧边对话线程（强绑定主会话：parentThreadId + 创建时快照继承父线程最近 6 轮；不写窗口焦点、不广播侧栏）
    case 'threads:createSide': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const parentThreadId = asString(payload.parentThreadId);
      const title = asString(payload.title).trim();
      const initialContext = payload.initialContext as
        | { selectedText?: unknown; anchorMessageId?: unknown }
        | undefined;
      if (!parentThreadId) {
        return { ok: false, error: 'invalid-side-payload' };
      }
      const snapshot = readSnapshot();
      const parent = snapshot.threads.find((t) => t.id === parentThreadId);
      if (!parent) {
        return { ok: false, error: 'parent-thread-not-found' };
      }
      // info 快照继承：读父线程会话文件最近 6 轮（含未落盘消息同步），截断 8k 字符；
      // info 仅做本地文件读取，模型压缩改到后台执行，创建接口立即返回
      const rawDigest = await collectRecentTurnsDigest(parentThreadId);
      const selectedText =
        typeof initialContext?.selectedText === 'string' ? initialContext.selectedText.trim() : '';
      const now = Date.now();
      const thread: IdeChatThread = {
        id: `thread-${now}-${randomUUID().slice(0, 6)}`,
        title: title.slice(0, 200) || DEFAULT_THREAD_TITLE,
        createdAt: now,
        updatedAt: now,
        previewCount: 0,
        hasUserMessages: false,
        // info 侧边对话归属父线程工作区，列表出口统一按 parentThreadId 过滤
        workspaceRoot: parent.workspaceRoot,
        parentThreadId,
      };
      snapshot.threads.unshift(thread);
      writeSnapshot(snapshot);
      // info 起始上下文先用原文摘要即时写入：保证创建秒回，且用户首轮发送不会缺失上下文
      const rawContent = buildSideContextContent(rawDigest, selectedText);
      let contextMessageId: string | null = null;
      if (rawContent) {
        const contextMessage: IdeChatMessage = {
          id: createIdeChatMessageId('user'),
          role: 'user',
          content: rawContent,
          // info 标记为侧栏上下文注入：不参与中断轮兜底与用户轮次语义
          meta: { sideContext: true },
        };
        contextMessageId = contextMessage.id;
        const snapshotAfter = readSnapshot();
        snapshotAfter.messages[thread.id] = [contextMessage];
        writeSnapshot(snapshotAfter);
        const ctx = sessionStoreContext(thread.id);
        if (ctx) {
          const contextMessages = snapshotAfter.messages[thread.id] ?? [];
          // info 串行落库：创建方拿到返回前保证上下文已写入会话文件（冷恢复可读）
          await enqueueJsonlWrite(thread.id, async () => {
            await syncSnapshotToJsonl({
              root: ctx.root,
              meta: ctx.meta,
              threadId: thread.id,
              messages: contextMessages as readonly SessionStoreMessage[],
            });
          });
        }
      }
      // info 后台压缩：原文摘要经 aux 模型压成精要后替换首条上下文（≤400 字），
      // info 完成后推送 side_context 事件让面板刷新；失败保留原文，不阻塞创建与首轮发送
      const contextPending = rawDigest.trim().length > 0;
      if (contextPending) {
        void (async () => {
          try {
            const compressed = (
              await generateIdeSideContextDigest({ digestText: rawDigest, threadId: parentThreadId })
            ).trim();
            if (compressed && contextMessageId) {
              const latest = readSnapshot();
              const ctx = sessionStoreContext(thread.id);
              // info 线程可能已在中途被删除：仅在仍存在时回写压缩摘要
              if (ctx && latest.threads.some((t) => t.id === thread.id)) {
                const nextMessages = (latest.messages[thread.id] ?? []).map((message) =>
                  message.id === contextMessageId
                    ? { ...message, content: buildSideContextContent(compressed, selectedText) }
                    : message,
                );
                latest.messages[thread.id] = nextMessages;
                writeSnapshot(latest);
                await enqueueJsonlWrite(thread.id, async () => {
                  await syncSnapshotToJsonl({
                    root: ctx.root,
                    meta: ctx.meta,
                    threadId: thread.id,
                    messages: nextMessages as readonly SessionStoreMessage[],
                  });
                });
              }
            }
          } catch (error) {
            aiLogger.warn(
              `[ide-chat] 侧边对话上下文压缩失败（保留原文）: ${error instanceof Error ? error.message : String(error)}`,
            );
          } finally {
            pushIdeChatEvent(yunaWinId, { type: 'side_context', threadId: thread.id, ready: true });
          }
        })();
      }
      return {
        ok: true,
        id: thread.id,
        title: thread.title,
        ...(contextPending ? { contextPending: true } : {}),
      };
    }
    // info 按 parentThreadId 查询侧边对话线程（冷恢复用；updatedAt 降序）
    case 'threads:listSide': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const parentThreadId = asString(payload.parentThreadId);
      if (!parentThreadId) {
        return { ok: false, error: 'invalid-side-payload' };
      }
      const snapshot = readSnapshot();
      const threads = snapshot.threads
        .filter((t) => t.parentThreadId === parentThreadId)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((t) => ({ ...t }));
      return { ok: true, threads };
    }
    // info 侧边对话摘要回传（用户手动触发；单次 aux 模型请求，摘要 ≤500 字）
    case 'chat:sideSummary': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const snapshot = readSnapshot();
      if (!threadId || !snapshot.threads.some((t) => t.id === threadId)) {
        return { ok: false, error: 'thread-not-found' };
      }
      // info 转录取自子线程自身会话内容（复用最近轮次采集：最近 40 轮、8k 字符内）
      const transcript = await collectRecentTurnsDigest(threadId, 40);
      if (!transcript.trim()) {
        return { ok: false, error: 'no-content' };
      }
      try {
        const summary = await generateIdeSideSummaryText({ transcriptText: transcript, threadId });
        return { ok: true, summary: summary.slice(0, 500) };
      } catch (error) {
        aiLogger.warn(
          `[ide-chat] 侧边对话摘要生成失败: ${error instanceof Error ? error.message : String(error)}`,
        );
        return { ok: false, error: 'side-summary-failed' };
      }
    }
    // info 重命名线程（手动命名锁定自动命名）
    case 'threads:rename': {
      const threadId = asString(argAt(args, 0));
      const title = normalizeDshSessionTitle(asString(argAt(args, 1)));
      if (!threadId || !title) {
        return { ok: false, error: 'invalid-rename-payload' };
      }
      const snapshot = readSnapshot();
      const thread = snapshot.threads.find((t) => t.id === threadId);
      if (!thread) {
        return { ok: false, error: 'thread-not-found' };
      }
      let appended: ReturnType<typeof appendDshHostSessionEvent>;
      try {
        appended = appendDshHostSessionEvent(threadId, {
          type: 'session/title',
          time: Date.now(),
          data: { title, messageSeqs: [], source: { kind: 'user' } },
        });
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error && error.message === 'dsh-session-log-invalid'
            ? error.message
            : 'invalid-dsh-session-event',
        };
      }
      thread.title = title;
      // info 手动重命名锁定自动命名（titleSource 状态机）
      thread.titleSource = 'manual';
      thread.updatedAt = appended.time;
      writeSnapshot(snapshot);
      // info 重命名后广播：其它窗口与侧栏分组中的标题同步刷新
      broadcastThreadsChanged({
        reason: 'renamed',
        threadId,
        workspaceRoot: thread.workspaceRoot ?? null,
        sourceWinId: yunaWinId,
      });
      return { ok: true, title, seq: appended.seq };
    }
    // info 设置/取消会话置顶：置顶记录独立持久化，不改线程更新时间与列表排序依据
    case 'threads:setPinned': {
      const threadId = asString(argAt(args, 0));
      const pinnedArg = argAt(args, 1);
      if (!threadId || typeof pinnedArg !== 'boolean') {
        return { ok: false, error: 'invalid-pin-payload' };
      }
      const snapshot = readSnapshot();
      const pinnedThread = snapshot.threads.find((t) => t.id === threadId);
      if (!pinnedThread) {
        return { ok: false, error: 'thread-not-found' };
      }
      const pinned = setSessionPinned(threadId, pinnedArg);
      // info 置顶变更后广播：侧栏置顶分组与其它窗口列表同步重排
      broadcastThreadsChanged({
        reason: 'pinned',
        threadId,
        workspaceRoot: pinnedThread.workspaceRoot ?? null,
        sourceWinId: yunaWinId,
      });
      return { ok: true, pinned };
    }
    // info 设置线程级模型覆盖（会话各自记忆模型；空值清除覆盖回落全局默认）
    case 'threads:setModelId': {
      const threadId = asString(argAt(args, 0));
      const rawModelId = argAt(args, 1);
      const modelId = typeof rawModelId === 'string' ? rawModelId.trim() : '';
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-model-payload' };
      }
      const snapshot = readSnapshot();
      const thread = snapshot.threads.find((t) => t.id === threadId);
      if (!thread) {
        return { ok: false, error: 'thread-not-found' };
      }
      // info 空值清除覆盖（回落全局默认）；不动 updatedAt 避免侧栏排序跳动
      if (modelId) {
        thread.modelId = modelId;
      } else {
        delete thread.modelId;
      }
      writeSnapshot(snapshot);
      // info 模型覆盖变更后广播：其它窗口的会话行模型标签同步刷新
      broadcastThreadsChanged({
        reason: 'model',
        threadId,
        workspaceRoot: thread.workspaceRoot ?? null,
        sourceWinId: yunaWinId,
      });
      return { ok: true };
    }
    // info 批量清除指向失效模型的会话覆盖（模型被删/被禁用后：UI 回落全局默认 + 数据侧同步清理）
    case 'threads:clearStaleModelOverrides': {
      const validIds = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [];
      const snapshot = readSnapshot();
      const changed = pruneStaleThreadModelOverrides(snapshot.threads, validIds);
      if (changed) {
        writeSnapshot(snapshot);
      }
      return { ok: true, cleared: changed };
    }
    // info 删除线程（含消息清理与运行轮中止；团队会话联动取消）
    case 'threads:delete': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-delete-payload' };
      }
      abortIdeChat(threadId);
      // info 线程已删除：中止闸门与实时快照随之作废（防残留状态泄漏到同 id 新线程）
      clearAutoResumeFence(threadId);
      clearLiveTurnSnapshot(threadId);
      // info 插件事件：会话销毁广播（官方 `session/disposed` `[session]` 载荷；有监听时零开销派发）
      emitCordisSessionDisposed({ threadId });
      // info 侧路问答联动取消并清理侧路历史（防删除线程后仍在途推送）
      cancelBtwQuestion(threadId);
      clearBtwHistory(threadId);
      // info 团队会话联动取消（与 chat:abort 相同语义；无团队会话时 no-op）
      abortTeamSessionIfRunning(threadId);
      // info 联动删除团队持久化记录（避免恢复链路读到孤儿团队快照）
      removeIdeTeamSessionRecord(threadId);
      // info 终端域 ACP 会话联动关闭（无渲染层 binding 时同样需要；解除进程级路由标记）
      closeTerminalAcpSession(threadId);
      // info 调试域会话联动清理（含未启动会话的 pending 断点，防线程删除后残留）
      disposeDapSession(threadId);
      // info 联动解锁挂起交互门（abortIdeChat 已触发 abort 信号，此处兜底清理注册表）
      abortInteractionWaitersForThread(threadId);
      // info 联动失效会话范围审批记忆（approve-for-session：会话结束记忆失效）
      clearSessionApprovals(threadId);
      // info 会话结束清理：xdev 线程运行时与 notice、out:// 回复注入缝、
      // info 会话顶层工具名表 + conflict 历史分桶（防进程级注册表随线程数累积）
      onIdeThreadEnded(threadId);
      // info 联动清理线程快照（磁盘快照残留会导致误回滚）
      clearThreadSnapshots(threadId);
      // info 清掉置顶记录，避免陈旧 id 占用列表容量
      setSessionPinned(threadId, false);
      const snapshot = readSnapshot();
      // info 先记被删线程归属（焦点回退需在同一工作区内取首个存活线程）
      const deletedRoot = snapshot.threads.find((t) => t.id === threadId)?.workspaceRoot ?? null;
      // info 焦点切换先于文件删除：回退目标排除被删线程自身，避免焦点仍指向将删会话
      const fallbackId = fallbackThreadIdAfterDelete(snapshot, threadId, deletedRoot);
      for (const [winId, cur] of Object.entries(snapshot.currentIdByWin)) {
        if (cur === threadId) {
          snapshot.currentIdByWin[winId] = fallbackId;
        }
      }
      if (snapshot.currentId === threadId) {
        snapshot.currentId = fallbackId;
      }
      // info 先落盘焦点切换（同步冲刷防抖窗口）：删除文件前持久化 current 已不指向被删会话
      writeSnapshot(snapshot);
      chatSnapshotPersist.flush();
      // info 再删 JSONL 会话文件（线程元信息仍在快照内，路径可解析；缺失/失败静默）
      // info 删除成功后才清统计：失败保留事件，避免会话文件仍在但统计被提前抹掉
      const sessionRemoval = removeThreadSessionFiles(threadId);
      snapshot.threads = snapshot.threads.filter((t) => t.id !== threadId);
      const dshFields = deleteDshSessionSnapshotThread(
        {
          events: snapshot.dshSessionEvents ?? {},
          issues: snapshot.dshSessionEventIssues ?? {},
        },
        threadId,
      );
      snapshot.dshSessionEvents = dshFields.events;
      snapshot.dshSessionEventIssues = dshFields.issues;
      delete snapshot.messages[threadId];
      delete snapshot.plans[threadId];
      delete snapshot.executedPlanKeys[threadId];
      delete snapshot.planApprovals[threadId];
      clearApprovedPlanReference(threadId);
      // info 联动清理轮次扩展状态（压缩基线/会话快照/实时输出缓冲）
      delete snapshot.compactState[threadId];
      // info 联动清理压缩复用快照（线程已删，preserve/中止锚点随之失效）
      delete snapshot.compactionReuse[threadId];
      delete snapshot.skillToolState[threadId];
      delete snapshot.agentSessions[threadId];
      // info 联动清理记忆抽取节奏基线
      delete snapshot.memoryState[threadId];
      // info 联动清理挂起交互门记录（线程已删，残留门会在启动对账时复活为孤儿）
      delete snapshot.pendingInteractions[threadId];
      // info 联动清理消息等待队列/暂停标记/中止策略（线程已删，残留会在启动对账时对幽灵线程派发）
      delete snapshot.pendingQueues[threadId];
      if (snapshot.pausedQueueThreads) {
        delete snapshot.pausedQueueThreads[threadId];
      }
      // info 联动清理编码 CLI ACP 绑定（T20 会话锁定解除）并关闭 ACP 子进程
      // info （延迟 require 打断循环：codeCliAcp handler 依赖本模块的 persist/append 导出）
      // info 线程删除联动：ACP 用量快照一并清理（防同 id 线程复用历史成本）
      delete snapshot.codeCliAcpUsage[threadId];
      if (snapshot.codeCliAcpBindings[threadId]) {
        delete snapshot.codeCliAcpBindings[threadId];
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const { acpCloseHandler } = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
          void acpCloseHandler({ threadId });
        } catch {
          // info ACP 层不可用（测试环境）时跳过进程关闭，绑定清理不受影响
        }
      }
      queueAbortPolicyByThread.delete(threadId);
      // info 线程删除联动：取消 goal 续跑待派发重试与队列 chat-in-flight 重试计数
      clearGoalContinuationRetry(threadId);
      // info 线程删除联动：清除续跑无进展抑制与活动切片基线（防同 id 线程复用串用）
      goalContinuationProgress.reset(threadId);
      goalContinuationMessageBaselines.delete(threadId);
      queueInflightRetriesByThread.delete(threadId);
      clearSubAgentLiveTexts(threadId);
      // info 联动移除子代理任务注册表条目：残留任务会被 persistSubAgentTasks 重新写回快照，
      // 重启后被 restoreSubAgentRegistry 复活（僵尸任务）
      removeSubAgentTasksForThread(threadId);
      // info 清除线程来源登记：线程已删除，避免同名 id 复用时串用旧来源
      setThreadSurfaceOrigin(threadId, null);
      // info 联动清理后台任务与待投递 follow-up：abortIdeChat 已取消 job，此处补投递队列（防已删线程复活轮次）
      dropFollowUpsForThread(threadId);
      // info 其余清理结果二次落盘（线程条目与消息等联动数据移除）
      writeSnapshot(snapshot);
      // info 删除后广播：所有窗口与侧栏分组据此移除该行（此前仅发起窗口本地刷新，其余视图停留旧行）
      broadcastThreadsChanged({
        reason: 'deleted',
        threadId,
        workspaceRoot: deletedRoot,
        sourceWinId: yunaWinId,
      });
      // info 历史删除成功后清统计（history → stats → rollup）；失败保留原统计
      void sessionRemoval
        .then((removed) => {
          if (removed) {
            purgeThreadUsage(threadId);
          }
        })
        .catch(() => undefined);
      return { ok: true };
    }
    // info 从磁盘 JSONL 恢复丢失的线程注册表（重置/清理后历史消息仍在磁盘时使用）：
    // info 扫描会话根 → 跳过已登记 id → 登记线程摘要 → 广播侧栏 → 异步 JSONL 装载消息
    case 'threads:recoverFromDisk': {
      const root = sessionStoreRoot();
      if (!root) {
        return { ok: false, error: 'session-root-unavailable' };
      }
      const snapshot = readSnapshot();
      const existingIds = new Set(snapshot.threads.map((t) => t.id));
      const { collectRecoveredThreads } = await import(
        '../../../aiRuntime/ide/session/threadRegistryRecoveryCore'
      );
      const recovered = await collectRecoveredThreads(root, existingIds);
      if (recovered.length === 0) {
        return { ok: true, recoveredCount: 0 };
      }
      const affectedRoots = new Set<string | null>();
      for (const item of recovered) {
        // info workspaceRoot 保持 header 原文：磁盘 JSONL 桶名按该键派生，归一改键会让装载
        // info 找不到文件（旧桶孤儿化）；身份键形态与存量裸路径均可被 workspaceRootsEqual 双向匹配
        const workspaceRoot: string | null = item.workspaceKey ? item.workspaceKey : null;
        snapshot.threads.unshift({
          id: item.id,
          title: item.title,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          previewCount: item.previewCount,
          hasUserMessages: item.previewCount > 0,
          workspaceRoot,
        });
        affectedRoots.add(workspaceRoot);
      }
      writeSnapshot(snapshot);
      // info 重新装载：hydrate 遍历快照线程读 JSONL 视图，恢复登记后需复位一次性标志重跑装载链；
      // info 在途首次装载先收敛再重跑，避免两次并发 hydrate；广播需等装载完成，
      // info 否则恢复行按空消息计算被侧栏过滤（恢复不可见）
      const inFlightHydration = sessionHydrationPromise;
      sessionHydrated = false;
      if (inFlightHydration) {
        await inFlightHydration;
      }
      await startSessionHydration();
      // info 恢复后广播：所有窗口侧栏按归属工作区刷新（多根逐个广播，缺省 root 全量刷新一次）；
      // info 发起窗口是设置面板无自身刷新链，广播不带 sourceWinId 保证含发起窗口在内的全部窗口刷新
      if (affectedRoots.size <= 1) {
        broadcastThreadsChanged({
          reason: 'created',
          workspaceRoot: affectedRoots.values().next().value ?? null,
        });
      } else {
        for (const rootKey of affectedRoots) {
          broadcastThreadsChanged({
            reason: 'created',
            workspaceRoot: rootKey,
          });
        }
      }
      return { ok: true, recoveredCount: recovered.length };
    }
    // info 读取线程分支图投影（回退面板 / 会话分叉树；POST 入参 threadId）
    case 'threads:sessionGraph': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const graph = await loadThreadSessionGraph(threadId);
      return { ok: true, graph };
    }
    // info 读取线程消息
    case 'threads:messages': {
      const threadId = asString(argAt(args, 0));
      // info 可选分页入参：第二参数给出 cursor/limit 时走分页，缺省保持旧全量返回
      const pageRequest = parseThreadMessagePageRequest(argAt(args, 1));
      // info 重启后的历史读取必须等待中断轮恢复落盘，避免返回缺少 failed 占位的瞬时快照
      await ensureSessionHydrated();
      const snapshot = readSnapshot();
      // info 读取兜底：会话装载未补到尾部占位时，在返回前补一次，避免重启瞬间漏掉 failed 记录
      if (threadId && appendUnfinishedTailToThread(snapshot, threadId)) {
        chatSnapshotPersist.push(snapshot);
      }
      // info 拉取时对账：崩溃遗留的 running/waiting_input 孤儿条目收敛为 failed（防幽灵进行中）
      if (snapshot.agentSessions[threadId]) {
        reconcileStaleAgentSession(snapshot, yunaWinId, [threadId]);
      }
      // info 待办恢复：进程重启后从工作区待办文件回灌（待办不随重启丢失）
      const workspaceRootForTodos = readIdeWorkspaceRoot();
      if (workspaceRootForTodos && threadId) {
        const persistedTodos = loadTodoList(workspaceRootForTodos, threadId);
        if (persistedTodos && persistedTodos.length > 0) {
          restoreTodos(threadId, persistedTodos);
        }
      }
      // info 附带会话快照（渲染层 AppMainWorkspace 的 extra.agentSession 恢复钩子消费）
      const sessionEntry = snapshot.agentSessions[threadId];
      // info 附带编码 CLI ACP 绑定（T20 渲染层发送分流/会话锁定恢复钩子消费；无绑定时显式 null）
      const codeCliAcpBinding = snapshot.codeCliAcpBindings[threadId] ?? null;
      // info 附带团队会话快照（渲染层 extra.teamSession 恢复钩子消费；无记录时字段缺省）
      // info 直接复用顶部对 ideTeamOrchestrator 的静态导入（该模块已被本文件静态依赖，不会引入新环）
      const teamSession = threadId ? getIdeTeamSessionSnapshot(threadId) : null;
      // info 该线程全部团队轮次快照（历史时间线混排数据源）
      const teamTurns = threadId ? getIdeTeamTurnSnapshots(threadId) : [];
      // info 进行中轮次实时内容（窗口重进/切回会话时渲染层无本地缓冲，靠它恢复正文/思考/工具卡片）
      // info 起点取运行态权威时刻，避免按首个事件时刻计时导致耗时偏短
      const runningStartedAt = threadId
        ? getIdeRunningTurnSummaries().find((item) => item.threadId === threadId)?.startedAt
        : undefined;
      const liveTurn = threadId ? readLiveTurnSnapshot(threadId, runningStartedAt) : null;
      // info 读取即重绑事件路由：窗口关闭后重进，后续流式事件回到当前展示窗口
      rebindThreadWinOnRead(threadId, yunaWinId);
      // info 入站凭据还原只作用于模型自产内容（assistant 正文与模型摘要），快照原值保持不变
      const secretRestorer = await createRuntimeSecretRestorer().catch(() => null);
      // info 统一消息出口：凭据还原 + 推理完整性剥离（全量与分页共用）
      const finalizeMessages = (messages: readonly IdeChatMessage[]): IdeChatMessage[] => {
        const restored = secretRestorer ? restoreInboundMessages(messages, secretRestorer) : messages;
        return restored.map((message) =>
          typeof message.content === 'string'
            ? { ...message, content: stripReasoningIntegrityFromPayloadJson(message.content) }
            : message,
        ) as IdeChatMessage[];
      };
      // info 分页请求：只返回本页消息与下一页游标（新增字段可选，旧字段形状不变）
      if (pageRequest && threadId) {
        try {
          // info tail 模式 + all：内部链路显式要全量（rewind/编辑等），保持旧全量形状
          if (pageRequest.all) {
            const transcriptAll = await loadThreadTranscriptMessages(
              threadId,
              snapshot.messages[threadId] ?? [],
            );
            return {
              ok: true,
              messages: finalizeMessages(transcriptAll),
              agentSession: sessionEntry
                ? attachSubAgentLiveOutput(buildAgentSessionSnapshot(threadId, sessionEntry))
                : null,
              codeCliAcpBinding,
              ...(teamSession ? { teamSession } : {}),
              ...(teamTurns.length > 0 ? { teamTurns } : {}),
              ...(liveTurn ? { liveTurn } : {}),
            };
          }
          // info tail 首屏：取尾部窗口（最多 limit 条），游标指向窗口首条之前（向前翻页起点）
          if (pageRequest.mode === 'tail') {
            const tailLimit = Math.min(
              MAX_SNAPSHOT_MESSAGE_PAGE,
              Math.max(1, Math.floor(pageRequest.limit ?? DEFAULT_SESSION_MESSAGE_PAGE_LIMIT)),
            );
            const sourceTail = await loadThreadTranscriptMessages(
              threadId,
              snapshot.messages[threadId] ?? [],
            );
            const startTail = Math.max(0, sourceTail.length - tailLimit);
            const window = sourceTail.slice(startTail);
            const hasMoreTail = startTail > 0;
            const first = window[0];
            // info 向前翻页游标：窗口首条 id；head 模式从「该 id 之后」继续取数
            const prevCursor =
              hasMoreTail && first
                ? encodeSessionMessageCursor({ id: first.id, index: startTail })
                : null;
            return {
              ok: true,
              messages: finalizeMessages(window),
              threadHasMore: hasMoreTail,
              threadNextCursor: prevCursor,
              threadTotal: sourceTail.length,
              agentSession: sessionEntry
                ? attachSubAgentLiveOutput(buildAgentSessionSnapshot(threadId, sessionEntry))
                : null,
              codeCliAcpBinding,
              ...(teamSession ? { teamSession } : {}),
              ...(teamTurns.length > 0 ? { teamTurns } : {}),
              ...(liveTurn ? { liveTurn } : {}),
            };
          }
          const page = await loadThreadMessagePage(
            threadId,
            snapshot.messages[threadId] ?? [],
            pageRequest,
          );
          return {
            ok: true,
            messages: finalizeMessages(page.messages),
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
            agentSession: sessionEntry
              ? attachSubAgentLiveOutput(buildAgentSessionSnapshot(threadId, sessionEntry))
              : null,
            codeCliAcpBinding,
            ...(teamSession ? { teamSession } : {}),
            ...(teamTurns.length > 0 ? { teamTurns } : {}),
            ...(liveTurn ? { liveTurn } : {}),
          };
        } catch (error) {
          // info 非法游标显式报错，避免调用方静默错页
          if (error instanceof SessionMessageCursorError) {
            return { ok: false, error: 'invalid-cursor' };
          }
          throw error;
        }
      }
      const transcriptMessages = await loadThreadTranscriptMessages(
        threadId,
        snapshot.messages[threadId] ?? [],
      );
      return {
        ok: true,
        // info UI 恒用全量视图：压缩区间原文内联可见（模型上下文仍走 snapshot 折叠投影）
        messages: finalizeMessages(transcriptMessages),
        agentSession: sessionEntry
          ? attachSubAgentLiveOutput(
              buildAgentSessionSnapshot(threadId, sessionEntry),
            )
          : null,
        codeCliAcpBinding,
        ...(teamSession ? { teamSession } : {}),
        ...(teamTurns.length > 0 ? { teamTurns } : {}),
        ...(liveTurn ? { liveTurn } : {}),
      };
    }
    // info 会话历史全文搜索（最新线程优先；按当前工作区过滤）
    // info 搜索源优先全量视图（entries 缓存投影，含压缩前原文），缓存缺失的线程回退快照折叠视图
    case 'threads:searchHistory': {
      const query = asString(argAt(args, 0));
      const limit = typeof argAt(args, 1) === 'number' ? (argAt(args, 1) as number) : 20;
      const allWorkspaces = argAt(args, 2) === true;
      const snapshot = readSnapshot();
      // info 按当前工作区身份键过滤（untitled/file 态线程归属身份键，裸 root 查不到）
      // info 身份按调用窗口解析（窗口级工作区隔离）
      const scoped = allWorkspaces
        ? snapshot.threads.filter((thread) => !thread.parentThreadId)
        : threadsForWorkspaceRoot(snapshot, readIdeIdentityForWindow(yunaWinId) ?? readIdeRootForWindow(yunaWinId));
      const transcriptByThread: Record<string, SessionSearchMessage[]> = {};
      for (const thread of scoped) {
        const cached = getCachedSessionEntries(thread.id);
        if (cached && cached.length > 0) {
          transcriptByThread[thread.id] = deriveTranscriptView(cached).messages;
        }
      }
      const hits = searchSessionHistory(
        scoped.map((t) => ({ id: t.id, title: t.title, updatedAt: t.updatedAt })),
        resolveSearchSource({
          threadIds: scoped.map((t) => t.id),
          transcriptByThread,
          foldedByThread: snapshot.messages,
        }),
        query,
        limit,
      );
      return { ok: true, hits };
    }
    // DSH sessions.fork：atSeq 取包含该持久事件前缀的最近可映射消息；省略时取最后一个已完成助手轮。
    case 'chat:dshForkSession': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.sessionId);
      if (!threadId) return { ok: false, error: 'invalid-dsh-fork-payload' };
      await ensureSessionHydrated();
      const snapshot = readSnapshot();
      const targetSeq = typeof payload.atSeq === 'number' && Number.isSafeInteger(payload.atSeq)
        ? payload.atSeq
        : undefined;
      let targetMessageId: string | undefined;
      if (targetSeq !== undefined) {
        const events = snapshot.dshSessionEvents?.[threadId] ?? [];
        for (let index = events.length - 1; index >= 0; index -= 1) {
          const event = events[index];
          if (event.seq > targetSeq) continue;
          const data = event.data && typeof event.data === 'object' && !Array.isArray(event.data)
            ? event.data as Record<string, unknown>
            : undefined;
          const nested = data?.message && typeof data.message === 'object' && !Array.isArray(data.message)
            ? data.message as Record<string, unknown>
            : undefined;
          const candidate = typeof nested?.id === 'string'
            ? nested.id
            : typeof data?.messageId === 'string'
              ? data.messageId
              : undefined;
          if (candidate) {
            targetMessageId = candidate;
            break;
          }
        }
      } else {
        const messages = snapshot.messages[threadId] ?? [];
        for (let index = messages.length - 1; index >= 0; index -= 1) {
          const message = messages[index];
          if (message.role === 'assistant') {
            targetMessageId = message.id;
            break;
          }
        }
      }
      if (!targetMessageId) {
        return { ok: false, error: 'dsh-fork-point-not-found' };
      }
      return forkThreadFromMessage(threadId, targetMessageId);
    }
    // DSH actionCards.act：把用户操作写入会话事件日志，供 action-card 投影恢复。
    case 'chat:dshActionCardAct': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.sessionId);
      const cardId = asString(payload.cardId);
      const action = asString(payload.action);
      const verb = asString(payload.verb);
      const cardData = payload.data;
      if (!threadId || !cardId || !action || !verb) {
        return { ok: false, error: 'invalid-action-card-request' };
      }
      try {
        const official = await actDshActionCardThroughOfficialService({
          threadId,
          cardId,
          verb,
          ...(cardData && typeof cardData === 'object' && !Array.isArray(cardData)
            ? { payload: cardData as Record<string, unknown> }
            : {}),
        });
        if (official !== undefined) return { ok: true, value: official };
        const decision = {
          cardId,
          action,
          phase: verb === 'dismiss' ? 'dismissed' : verb,
          ...(cardData && typeof cardData === 'object' && !Array.isArray(cardData)
            ? { data: cardData }
            : {}),
        };
        const event = appendDshHostSessionEvent(threadId, {
          type: 'action-cards/decision',
          time: Date.now(),
          data: decision as unknown as Record<string, unknown>,
        });
        broadcastToYunaWindows('ide-chat:event', { type: 'dsh_session_event', threadId, event });
        return { ok: true, value: { status: 'settled', decision } };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'action-card-event-write-failed',
        };
      }
    }
    // info 子 agent 会话快照查询（运行态优先，持久化兜底）
    case 'agent:getSession': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-get-session-payload' };
      }
      // info 内存运行态优先（runningTurns 含派发中的轮次，快照可能滞后）
      const running = getIdeRunningTurnSummaries().find(
        (item) => item.threadId === threadId,
      );
      const snapshot = readSnapshot();
      // info 拉取时对账：崩溃遗留的 running/waiting_input 孤儿条目收敛为 failed（防幽灵进行中）
      if (!running && snapshot.agentSessions[threadId]) {
        reconcileStaleAgentSession(snapshot, yunaWinId, [threadId]);
      }
      const entry = snapshot.agentSessions[threadId];
      // info 进行中轮次实时内容（窗口重进恢复数据源）+ 读取即重绑事件路由
      const liveTurn = readLiveTurnSnapshot(threadId, running?.startedAt);
      rebindThreadWinOnRead(threadId, yunaWinId);
      if (!running && !entry) {
        return { ok: true, session: null };
      }
      if (running && !entry) {
        // info 运行中但快照未及落库：派生临时 running 条目
        const session = buildAgentSessionSnapshot(
          threadId,
          deriveStartedEntry(threadId, { lastUserText: '', lastAssistantText: '' }, running.startedAt),
        );
        attachSubAgentLiveOutput(session);
        return { ok: true, session, ...(liveTurn ? { liveTurn } : {}) };
      }
      if (running && entry && entry.status !== 'running') {
        // info 快照滞后（持久化为终态但实际又在运行）：以运行态覆盖
        const session = buildAgentSessionSnapshot(
          threadId,
          deriveStartedEntry(threadId, {
            lastUserText: entry.lastInputSummary,
            lastAssistantText: '',
          }, running.startedAt),
        );
        attachSubAgentLiveOutput(session);
        return { ok: true, session, ...(liveTurn ? { liveTurn } : {}) };
      }
      // info 终态条目也可能有存活的后台子任务流（TaskCreate 异步收尾），同样注入
      const session = buildAgentSessionSnapshot(threadId, entry);
      attachSubAgentLiveOutput(session);
      return { ok: true, session, ...(liveTurn ? { liveTurn } : {}) };
    }
    // info 子 agent 输入注入：线程运行中时排队（interrupt 语义标记）；未运行提示走正常发送
    case 'agent:sendInput': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const params: AgentSendInputParams = {
        threadId: asString(payload.threadId),
        agentId: asString(payload.agentId) || asString(payload.threadId),
        message: asString(payload.message),
        interrupt: payload.interrupt === true,
      };
      if (!params.threadId || !params.message) {
        return { ok: false, error: 'invalid-send-input-payload' };
      }
      // info 子任务分流：agentId 为子任务（ta-N）时注入该任务的输入队列（interrupt 抢占续跑），
      // 不再误落主线程消息列表——面板输入框直达选中子任务
      if (params.agentId !== params.threadId) {
        return sendSubAgentTaskInput(params.agentId, params.message, params.interrupt);
      }
      const running = isIdeChatRunning(params.threadId);
      const derived = deriveSendInput(running, params);
      if (!derived.ok) {
        return { ok: false, error: derived.error };
      }
      // info 输入排队：追加为用户消息落库（下次轮次携带上下文）
      if (derived.queued) {
        const snapshot = readSnapshot();
        const list = snapshot.messages[params.threadId] ?? [];
        list.push({
          id: createIdeChatMessageId('user'),
          role: 'user',
          content: params.message,
        });
        snapshot.messages[params.threadId] = list;
        writeSnapshot(snapshot);
      }
      return { ok: true, queued: derived.queued, interrupted: derived.interrupted };
    }
    // info 子 agent 等待：轮询运行态直至完成或超时
    case 'agent:wait': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const agentIds = Array.isArray(payload.agentIds) ? payload.agentIds.map(asString) : [];
      // info 参数归一：agentIds 空即无效载荷；timeoutMs 非正数回落 30s
      // info （负值/NaN 直通会令 deadline 立即过期 → 恒 timedOut）
      if (!threadId || agentIds.length === 0) {
        return { ok: false, error: 'invalid-wait-payload' };
      }
      const timeoutMs =
        typeof payload.timeoutMs === 'number' &&
        Number.isFinite(payload.timeoutMs) &&
        payload.timeoutMs > 0
          ? payload.timeoutMs
          : 30_000;
      // info 子任务分流：agentIds 含子任务（ta-N）时轮询条件并入子任务活跃态
      const subTaskIds = agentIds.filter((id) => id !== threadId);
      const pollOnce = (): boolean =>
        isIdeChatRunning(threadId) ||
        subTaskIds.some((id) => isSubAgentTaskActive(id));
      const buildStatuses = (
        running: boolean,
      ): Record<string, AgentWaitStatus> => {
        const statuses = deriveWaitStatuses(
          agentIds,
          threadId,
          readSnapshot().agentSessions[threadId],
          running,
        );
        // info 子任务状态覆盖：按注册表实际状态映射（宿主单 agent 模型下 derive 只认 threadId）
        for (const id of subTaskIds) {
          const st = getSubAgentTaskStatus(id);
          statuses[id] = {
            status: (st as AgentWaitStatus['status'] | null) ?? 'unknown',
          };
        }
        return statuses;
      };
      if (!pollOnce()) {
        return { ok: true, timedOut: false, statuses: buildStatuses(false) };
      }
      const deadline = Date.now() + timeoutMs;
      // info 200ms 步进轮询；await 让出事件循环，不阻塞其他 RPC
      for (;;) {
        await new Promise((r) => setTimeout(r, 200));
        if (!pollOnce()) {
          return { ok: true, timedOut: false, statuses: buildStatuses(false) };
        }
        if (Date.now() >= deadline) {
          return { ok: true, timedOut: true, statuses: buildStatuses(true) };
        }
      }
    }
    // info 子 agent 恢复：宿主条目重置为 running；子任务（ta-N）不适用——恢复走 Agent 的 resume_agent 重派
    case 'agent:resume': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-resume-payload' };
      }
      const agentId = asString(payload.agentId) || threadId;
      // info 子任务分流：面板 resume 对子任务不产生幽灵态（重派由 resume_agent 工具承担），明确指引
      if (agentId !== threadId) {
        return {
          ok: true,
          changed: false,
          runningTurnActive: isSubAgentTaskActive(agentId),
          subagentResumeHint: true,
        };
      }
      const snapshot = readSnapshot();
      const entry = snapshot.agentSessions[threadId];
      const derived = deriveLifecycle('resume', entry);
      if (!derived) {
        return { ok: false, error: 'not-found' };
      }
      if (derived.changed) {
        snapshot.agentSessions[threadId] = {
          ...entry,
          status: 'running',
          closedAt: null,
          lastError: null,
          updatedAt: Date.now(),
        };
        writeSnapshot(snapshot);
        scheduleAgentSessionSync(yunaWinId, threadId);
      }
      // info 附带真实轮次状态：resume 仅重置面板态（续跑由用户重发消息），
      // 无运行轮时渲染层明确提示，避免「running 但实际无轮」的幽灵态误导
      return {
        ok: true,
        changed: derived.changed,
        runningTurnActive: isIdeChatRunning(threadId),
      };
    }
    // info 子 agent 关闭：中止运行轮 + 落库 closed 终态；子任务（ta-N）走注册表通道
    case 'agent:close': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-close-payload' };
      }
      const agentId = asString(payload.agentId) || threadId;
      // info 子任务分流：abort + stopped 终态（与 close_agent 工具语义一致），不误停主会话轮
      if (agentId !== threadId) {
        const sub = closeSubAgentTask(yunaWinId, threadId, agentId);
        if (!sub.ok) {
          return { ok: false, error: sub.error };
        }
        if (sub.changed) {
          scheduleAgentSessionSync(yunaWinId, threadId);
        }
        return { ok: true, changed: sub.changed };
      }
      const snapshot = readSnapshot();
      const entry = snapshot.agentSessions[threadId];
      const derived = deriveLifecycle('close', entry);
      if (!derived) {
        return { ok: false, error: 'not-found' };
      }
      // info 幂等：已终态直接成功
      if (derived.changed) {
        abortIdeChat(threadId);
        snapshot.agentSessions[threadId] = {
          ...entry,
          status: 'closed',
          closedAt: Date.now(),
          updatedAt: Date.now(),
        };
        writeSnapshot(snapshot);
        scheduleAgentSessionSync(yunaWinId, threadId);
      }
      return { ok: true, changed: derived.changed };
    }
    // info 选中线程（按窗口记录焦点线程，互不串扰）
    case 'threads:select': {
      const threadId = asString(argAt(args, 0));
      const snapshot = readSnapshot();
      const previousThreadId = readCurrentId(snapshot, yunaWinId);
      writeCurrentId(snapshot, yunaWinId, threadId || null);
      // info 焦点游标仅是窗口级 UI 状态：走轻量落盘通道（内存权威 + 防抖原子写），
      // 不触发 JSONL 镜像与保留治理——长会话快照全量序列化是切换卡顿的主因，游标写不必付全量成本
      persistSnapshotFieldsSoon(snapshot);
      // info 切换会话即作废旧会话的空闲维护（串行应用，并发切换最终状态确定）；
      // info 同一线程重复选中不算切换，保留其已排程维护
      if (previousThreadId !== (threadId || null)) {
        void applySessionIdleFocusChange(previousThreadId, threadId || null);
      }
      // info 焦点登记变更定向推送发起窗口：渲染层 currentId 仅在 UI 选择路径更新，
      // 外部直连（自动化/调试）登记焦点后渲染层无感知，审批卡等门事件会被旧焦点门控丢弃
      pushIdeChatEvent(yunaWinId, { type: 'threads_focus_changed', threadId });
      return { ok: true };
    }
    // info 发送消息（异步流式，事件经 ide-chat:event 推送）
    case 'chat:send': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      // info 用户显式发送新消息后解除启动期中断保护，允许后续正常续跑
      const sendThreadId = asString(payload.threadId);
      if (sendThreadId) {
        interruptedBootThreads.delete(sendThreadId);
      }
      // info /review 在各模式下统一走主进程审查（含 team 模式），不进入团队编排
      const builtinCommand = resolveBuiltinSlashCommand(asString(payload.text));
      // info 参数策略拒绝：声明不接受参数的命令带参时先回执用法，避免进入团队/自动升级分流
      if (builtinCommand?.rejection) {
        pushIdeChatEvent(yunaWinId, {
          type: 'agent_ui_hint',
          threadId: asString(payload.threadId),
          ok: false,
          message: builtinCommand.rejection.message,
        });
        return { ok: false, error: builtinCommand.rejection.code };
      }
      if (builtinCommand?.name === 'review') {
        return startChatSend(yunaWinId, payload);
      }
      // info side:true 文件命令走侧路问答（内置命令优先；侧问不写入主会话历史）
      const sideThreadId = asString(payload.threadId);
      const sideText = asString(payload.text);
      if (
        !builtinCommand &&
        sideThreadId &&
        sideText.trim() &&
        readSnapshot().threads.some((thread) => thread.id === sideThreadId)
      ) {
        if (await tryRunSideFileCommand(yunaWinId, sideThreadId, sideText)) {
          return { ok: true };
        }
      }
      // info mode:'team' 分流到团队编排器（用户消息落库逻辑共用）
      if (asString(payload.mode) === 'team') {
        return startChatSendForTeam(yunaWinId, payload);
      }
      // info 自动升级：复杂请求或改动规模达标时走团队编排（设置可关）
      if (await shouldAutoUpgradeToTeam(yunaWinId, payload)) {
        return startChatSendForTeam(yunaWinId, { ...payload, mode: 'team' });
      }
      return startChatSend(yunaWinId, payload);
    }
    // info 入队消息等待队列（空闲即退化为直发；执行中留待齐活后自动排空）
    case 'queue:enqueue': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const text = asString(payload.text);
      const parts = asParts(payload.parts);
      // info 正文与 parts 皆空无派发意义（与 chat:send 基础校验同口径）
      if (!threadId || (!text.trim() && !parts)) {
        return { ok: false, error: 'invalid-queue-enqueue-payload' };
      }
      // info 特性信封解析：非法信封拒绝入队（不静默降级为 app，防排队消息丢失特性域）
      const featureEnvelope = extractFeatureTurnInput(payload);
      if (!featureEnvelope.ok) {
        return { ok: false, error: `invalid-feature-envelope:${featureEnvelope.error}` };
      }
      const snapshot = readSnapshot();
      if (!snapshot.threads.some((t) => t.id === threadId)) {
        return { ok: false, error: 'thread-not-found' };
      }
      // info side:true 文件命令不排队：直接走侧路问答（可在主轮进行中执行）
      const queuedBuiltin = resolveBuiltinSlashCommand(text);
      if (!queuedBuiltin && !parts && text.trim()) {
        if (await tryRunSideFileCommand(yunaWinId, threadId, text)) {
          return { ok: true };
        }
      }
      const mode = asString(payload.mode);
      const modelId = asString(payload.modelId);
      const item: FeatureEnvelopeQueueItem = {
        id: randomUUID(),
        createdAt: Date.now(),
        status: 'queued',
        text,
        ...(parts ? { parts } : {}),
        ...(mode ? { mode } : {}),
        ...(modelId ? { modelId } : {}),
        ...(payload.planExecute !== undefined
          ? { planExecute: payload.planExecute }
          : {}),
        ...(parseKnowledgeBaseIds(payload.knowledgeBaseIds)
          ? { knowledgeBaseIds: parseKnowledgeBaseIds(payload.knowledgeBaseIds) }
          : {}),
        ...(parseKnowledgeItemIds(payload.knowledgeItemIds)
          ? { knowledgeItemIds: parseKnowledgeItemIds(payload.knowledgeItemIds) }
          : {}),
        // info 按轮联网开关入队即持久化（出队重建 / 重启恢复均保真）
        ...(parseWebSearch(payload.webSearch) !== undefined
          ? { webSearch: parseWebSearch(payload.webSearch) }
          : {}),
        ...(asString(payload.dshRequestId).trim()
          ? { dshRequestId: asString(payload.dshRequestId).trim() }
          : {}),
        // info 信封字段入队即持久化（出队重建 / 重启恢复均保真）
        ...toFeatureEnvelopeFields(featureEnvelope.value),
      };
      snapshot.pendingQueues[threadId] = enqueueItem(
        snapshot.pendingQueues[threadId] ?? [],
        item,
      );
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      // info 入队即拉起兜底看门狗：待发项存在期间必须有周期性重试，防各触发路径漏触发导致队首滞留
      ensureQueueDrainWatchdog();
      // info 空闲即直发（出队入口内部按齐活判定兜底）
      attemptDrain(threadId);
      return { ok: true, queue: readSnapshot().pendingQueues[threadId] ?? [], itemId: item.id };
    }
    // info 查询线程消息等待队列（暂停标记随行）
    case 'queue:list': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const snapshot = readSnapshot();
      const queue = snapshot.pendingQueues[threadId] ?? [];
      return {
        ok: true,
        queue,
        paused: snapshot.pausedQueueThreads?.[threadId] === true,
        liveSteered: countLiveSteered(queue),
      };
    }
    // DSH 队列动作：编辑原位替换、移除待发项、将运行中待发项升级为轮内 steer。
    case 'queue:update': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const itemId = asString(payload.itemId);
      const action = payload.action;
      if (!threadId || !itemId || !action || typeof action !== 'object') {
        return { ok: false, error: 'gateway/bad-request' };
      }
      const snapshot = readSnapshot();
      const queue = snapshot.pendingQueues[threadId] ?? [];
      const running = isIdeChatRunning(threadId) || isTeamSessionRunning(threadId);
      const result = applyIdeChatQueueAction(
        queue,
        itemId,
        action as IdeChatQueueAction,
        running,
      );
      if (!result.ok) {
        return { ok: false, error: result.code };
      }
      if (result.list.length > 0) snapshot.pendingQueues[threadId] = result.list;
      else delete snapshot.pendingQueues[threadId];
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      if (result.kind === 'steer') {
        rememberThreadWin(threadId, yunaWinId);
        clearAutoResumeFence(threadId);
        resetGenericContinuation(threadId);
        fireSteer(threadId);
        markThreadContextSteerPending(
          threadId,
          estimateHistoryTokens([{ role: 'system', content: result.item.text }], resolveThreadTokenContext(threadId)),
        );
        void enqueueFollowUpAndWaitIdle({
          kind: 'steer',
          threadId,
          text: result.item.text,
          ...(result.item.parts ? { parts: result.item.parts } : {}),
          ...(result.item.dshRequestId ? { dshRequestId: result.item.dshRequestId } : {}),
        });
      }
      return {
        ok: true,
        accepted: true,
        queue: result.list,
        paused: snapshot.pausedQueueThreads?.[threadId] === true,
      };
    }
    // info 队列拖拽重排：同集合校验 + dispatching 在场整体拒绝（防移动在飞队首）
    case 'queue:reorder': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const orderedIds = Array.isArray(payload.orderedIds)
        ? payload.orderedIds.filter((id): id is string => typeof id === 'string')
        : null;
      if (!threadId || !orderedIds) {
        return { ok: false, error: 'invalid-reorder' };
      }
      const snapshot = readSnapshot();
      const queue = snapshot.pendingQueues[threadId] ?? [];
      // info dispatching 盾支持重排会破坏在飞队首语义，整体拒绝
      if (queue.some((item) => item.status === 'dispatching')) {
        return { ok: false, error: 'queue-dispatching' };
      }
      const reordered = reorderItems(queue, orderedIds);
      if (!reordered) {
        return { ok: false, error: 'invalid-reorder' };
      }
      if (reordered.length > 0) {
        snapshot.pendingQueues[threadId] = reordered;
      } else {
        delete snapshot.pendingQueues[threadId];
      }
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      return {
        ok: true,
        queue: reordered,
        paused: snapshot.pausedQueueThreads?.[threadId] === true,
      };
    }
    // info 删除队列项（dispatching 拒绝删除）
    case 'queue:remove': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const itemId = asString(payload.itemId);
      if (!threadId || !itemId) {
        return { ok: false, error: 'invalid-remove-payload' };
      }
      const snapshot = readSnapshot();
      const queue = snapshot.pendingQueues[threadId] ?? [];
      const target = queue.find((item) => item.id === itemId);
      // info 在飞项不可删除（归属当前回合）
      if (target?.status === 'dispatching') {
        return { ok: false, error: 'item-dispatching' };
      }
      const remaining = removeItem(queue, itemId);
      if (remaining.length > 0) {
        snapshot.pendingQueues[threadId] = remaining;
      } else {
        delete snapshot.pendingQueues[threadId];
      }
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      return {
        ok: true,
        queue: remaining,
        paused: snapshot.pausedQueueThreads?.[threadId] === true,
      };
    }
    // info 原子取出队列项（编辑回填：立即移出 + 返回完整载荷）
    case 'queue:take': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const itemId = asString(payload.itemId);
      if (!threadId || !itemId) {
        return { ok: false, error: 'invalid-take-payload' };
      }
      const snapshot = readSnapshot();
      const taken = takeItem(snapshot.pendingQueues[threadId] ?? [], itemId);
      if (!taken) {
        return { ok: false, error: 'item-unavailable' };
      }
      if (taken.list.length > 0) {
        snapshot.pendingQueues[threadId] = taken.list;
      } else {
        delete snapshot.pendingQueues[threadId];
      }
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      return {
        ok: true,
        item: taken.item,
        queue: taken.list,
        paused: snapshot.pausedQueueThreads?.[threadId] === true,
      };
    }
    // info 暂停自动出队（会话级 flag；暂停期间 attemptDrain 早退）
    case 'queue:pause': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const snapshot = readSnapshot();
      snapshot.pausedQueueThreads = {
        ...(snapshot.pausedQueueThreads ?? {}),
        [threadId]: true,
      };
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      return {
        ok: true,
        queue: snapshot.pendingQueues[threadId] ?? [],
        paused: true,
      };
    }
    // info 恢复自动出队（清 flag + 立即尝试排空）
    case 'queue:resume': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const snapshot = readSnapshot();
      if (snapshot.pausedQueueThreads?.[threadId]) {
        const next = { ...snapshot.pausedQueueThreads };
        delete next[threadId];
        snapshot.pausedQueueThreads = next;
      }
      writeSnapshot(snapshot);
      pushQueueUpdate(yunaWinId, threadId);
      // info 恢复时待发项仍在：拉起兜底看门狗保证后续周期重试
      ensureQueueDrainWatchdog();
      // info 恢复即排空（齐活判定内部兜底，非齐活时早退）
      attemptDrain(threadId);
      return {
        ok: true,
        queue: snapshot.pendingQueues[threadId] ?? [],
        paused: false,
      };
    }
    // info 终止并发送队首：中止当前回合但保留队列，结算后 onSettled 以 keep-head 续发队首
    case 'queue:terminateAndSendHead': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const head = (readSnapshot().pendingQueues[threadId] ?? [])[0];
      // info 无队首或在飞队首：无「待发队首」语义
      if (!head || head.status === 'dispatching') {
        return { ok: false, error: 'no-head' };
      }
      rememberThreadWin(threadId, yunaWinId);
      // info 有运行回合：置 keep-head 策略后中止，onSettled 结算保留队列再续发队首；
      // info 无运行回合：不置策略（防残留），但点击本身是显式意图 —— 复用「中止」的联动清理
      // info （取消该线程后台任务、停子 Agent、解锁挂起门、丢弃待投递结果），把线程收敛到齐活后再出队。
      // info 这正是「回合已结束、只剩常驻后台任务在跑」时点击无反应的出口（此前只 scheduleQueueDrain，
      // info 被 isThreadFullyIdle 的「运行中后台任务」判据永久挡住 → 静默早退）。
      if (isIdeChatRunning(threadId) || isTeamSessionRunning(threadId)) {
        queueAbortPolicyByThread.set(threadId, 'keep-head');
        abortIdeChat(threadId);
        abortTeamSessionIfRunning(threadId);
      } else if (isTerminalAcpTurnActive(threadId)) {
        // info 终端 ACP 回合：停止后由队列调度/看门狗续发队首（ACP 无 onSettled 钩子可承载 keep-head）
        stopTerminalAcpChat(threadId);
        scheduleQueueDrain(threadId);
      } else {
        abortIdeChat(threadId);
        scheduleQueueDrain(threadId);
        // info 仍被持久阻塞源挡住时回传 blocked：渲染层据此给出可见提示，禁止静默
        const blocker = describePersistentDrainBlocker(threadId);
        if (blocker) {
          aiLogger.info(
            `[ide-chat] 终止并发送被持久阻塞源挡住: thread=${threadId} blocker=${blocker}`,
          );
          return {
            ok: false,
            error: 'blocked',
            queue: readSnapshot().pendingQueues[threadId] ?? [],
            paused: readSnapshot().pausedQueueThreads?.[threadId] === true,
          };
        }
      }
      return {
        ok: true,
        queue: readSnapshot().pendingQueues[threadId] ?? [],
        paused: readSnapshot().pausedQueueThreads?.[threadId] === true,
      };
    }
    // info cleanse 修复循环触发入口（AG7b）：异步启动并返回运行 id；进度/报告经事件通道推送
    case 'cleanse:start': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const workspaceRoot = asString(payload.workspaceRoot);
      const threadId = asString(payload.threadId);
      const checkers = asStringList(payload.checkers);
      const maxRounds =
        typeof payload.maxRounds === 'number' && Number.isFinite(payload.maxRounds)
          ? Math.max(1, Math.floor(payload.maxRounds))
          : undefined;
      if (!threadId) {
        return { ok: false, error: 'invalid-cleanse-payload' };
      }
      // info 工作区根缺省回落线程归属根（与轮次派发同口径解析）
      const resolvedRoot = workspaceRoot || resolveThreadWorkspaceRoot(readSnapshot(), threadId, yunaWinId) || '';
      const deps: CleanseServiceDeps = {
        threadExists: (id) => readSnapshot().threads.some((t) => t.id === id),
        pushEvent: (event) => pushIdeChatEvent(yunaWinId, event),
        // info 终态报告落会话流（与 /compact /goal 结果相同形态，重载后可回看）
        appendResult: (threadId, text) => appendCompactCommandResult(yunaWinId, threadId, text),
      };
      return await startCleanseRun(deps, { workspaceRoot: resolvedRoot, threadId, ...(checkers ? { checkers } : {}), ...(maxRounds !== undefined ? { maxRounds } : {}) });
    }
    // info cleanse 运行快照查询（运行中状态与结果可查）
    case 'cleanse:status': {
      const runId = asString(argAt(args, 0));
      if (!runId) {
        return { ok: false, error: 'invalid-cleanse-payload' };
      }
      const snapshot = getCleanseRunSnapshot(runId);
      if (!snapshot) {
        return { ok: false, error: 'run-not-found' };
      }
      return { ok: true, run: snapshot };
    }
    // info cleanse 运行控制（暂停/恢复/取消；同文件所有权冲突时按需暂停或取消）
    case 'cleanse:control': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const runId = asString(payload.runId);
      const action = asString(payload.action);
      if (!runId || (action !== 'pause' && action !== 'resume' && action !== 'cancel')) {
        return { ok: false, error: 'invalid-cleanse-payload' };
      }
      return controlCleanseRun(runId, action as CleanseControlAction);
    }
    // info 用户「继续」：优先原样续跑未被回答的 prompt，否则注入隐藏续跑指令
    case 'chat:continue': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-continue-payload' };
      }
      // info 启动期已恢复为中断失败轮的线程不再自动续跑，等待用户显式发送新消息
      if (interruptedBootThreads.has(threadId)) {
        return { ok: true, resumed: false, reason: 'interrupted-restored' };
      }
      // info 特性信封与发送同口径：非法信封直接拒绝，合法信封随续跑轮透传
      const featureEnvelope = extractFeatureTurnInput(payload);
      if (!featureEnvelope.ok) {
        return { ok: false, error: `invalid-feature-envelope:${featureEnvelope.error}` };
      }
      // info 用户显式「继续」与发送同语义：解除中止闸门（自主续跑随用户动作恢复）
      clearAutoResumeFence(threadId);
      // info 流 nonce 随两类续跑派发回传，保证增量/终态事件通过渲染层陈旧过滤
      const streamNonce =
        typeof payload.streamNonce === 'number' ? payload.streamNonce : undefined;
      // info 运行中继续会与在途轮抢同一段历史：由渲染层在空闲后重试
      if (isThreadBusyIncludingAcp(threadId)) {
        return { ok: false, error: 'chat-in-flight' };
      }
      const snapshot = readSnapshot();
      const history = snapshot.messages[threadId];
      if (!history || history.length === 0) {
        return {
          ok: false,
          error: snapshot.threads.some((thread) => thread.id === threadId)
            ? 'continue-empty-history'
            : 'thread-not-found',
        };
      }
      // info 编码 CLI 会话由 ACP 承接回合，不参与原生续跑
      if (snapshot.codeCliAcpBindings[threadId]) {
        return { ok: false, error: 'continue-acp-unsupported' };
      }
      rememberThreadWin(threadId, yunaWinId);
      const plan = resolveTurnResumePlan(projectResumeTurnMessages(history));
      if (plan.kind === 'resume') {
        const dropIds = plan.dropIndexes
          .map((index) => history[index]?.id)
          .filter((id): id is string => !!id);
        if (plan.dropIndexes.length > 0) {
          // info 按原生续跑计划剔除截断助手轮：保留原始 prompt 原样在历史中，不新增用户消息
          const next = readSnapshot();
          next.messages[threadId] = buildNativeResumeMessages(
            next.messages[threadId] ?? [],
            plan,
          ) as IdeChatMessage[];
          writeSnapshot(next);
          persistTrailingTurnDiscard(threadId, dropIds);
        }
        // info 原样续跑：不追加用户消息、不注入续跑提示，直接让模型回答原始 prompt
        dispatchTurn(
          readThreadWin(threadId),
          threadId,
          plan.promptText,
          streamNonce !== undefined ? { streamNonce } : {},
          featureEnvelope.value,
        );
        return { ok: true, resumed: true };
      }
      // info 上轮已有产出：以隐藏续跑指令接续，避免合成用户提示造成重复回答
      resetGenericContinuation(threadId);
      dispatchTurn(
        readThreadWin(threadId),
        threadId,
        '',
        {
          ...(streamNonce !== undefined ? { streamNonce } : {}),
          continuation: true,
          continuationReason: 'manual-continue',
          continuationRound: 1,
          continuationMaxRounds: 1,
        },
        featureEnvelope.value,
      );
      return { ok: true, resumed: false };
    }
    // info 中止当前对话轮（入参可带 {threadId, detachTools?}）
    case 'chat:abort': {
      const abortRequest = argAt(args, 0);
      const abortRecord =
        typeof abortRequest === 'object' && abortRequest !== null
          ? (abortRequest as Record<string, unknown>)
          : null;
      const threadId = asString(abortRequest) || asString(abortRecord?.threadId);
      // info 中断后台化语义：detachTools=true 时运行中 bash/eval 转后台，不按错误取消
      const disposition = resolveAbortToolDisposition(abortRequest);
      if (threadId) {
        // info 显式默认：手动中止 → 全量回填队列（须在 abort 触发 onSettled 前置位）
        queueAbortPolicyByThread.set(threadId, 'flush');
      }
      // info 单个收尾步骤异常不阻断后续清理与队列回填：全部步骤各自容错并记录日志
      const runAbortStep = (step: string, fn: () => void): void => {
        try {
          fn();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          aiLogger.error(
            `[ideChat] abort step failed: step=${step} thread=${threadId || 'unknown'} message=${message}`,
          );
        }
      };
      if (disposition.detachTools) {
        aiLogger.debug(`[ideChat] 中止请求转后台工具: thread=${threadId || 'unknown'}`);
      }
      runAbortStep('abortIdeChat', () => abortIdeChat(threadId));
      // info 用户中止闸门置位：此后该线程一切自主开轮（目标续跑/通用续跑/后台结果兜底/服务完成）
      // info 一律暂停，直到用户再次显式发消息（steer/发送）或显式继续
      if (threadId) {
        runAbortStep('setAutoResumeFence', () => setAutoResumeFence(threadId, '用户中止'));
      }
      // info 侧路问答同线程联动取消（取消安全：中止生成且不写侧路历史）
      runAbortStep('cancelBtwQuestion', () => cancelBtwQuestion(threadId));
      // info 用户中止即抢占：重置通用续跑计数并取消待派发定时；断跨轮循环防护连续序列
      runAbortStep('resetGenericContinuation', () => resetGenericContinuation(threadId));
      runAbortStep('resetThreadLoopGuard', () => resetThreadLoopGuard(threadId));
      // info 团队会话联动取消（无团队会话时 no-op）
      runAbortStep('abortTeamSession', () => abortTeamSessionIfRunning(threadId));
      // info 终端域 ACP 回合联动取消（中止后终态映射为 done，不弹错误气泡）
      runAbortStep('stopTerminalAcpChat', () => stopTerminalAcpChat(threadId));
      // info 用户中止即「停下并把待发消息还给我」：立即回填队列，不等 onSettled。
      // info 仅剩后台任务的等待态没有在途回合、onSettled 不会再触发；在途回合时出队看门狗
      // info 也可能先于终态把队首当空闲派发出去，故统一在 abort 当下回填并清除中止策略。
      if (threadId) {
        queueAbortPolicyByThread.delete(threadId);
        runAbortStep('flushQueueToComposer', () => flushQueueToComposer(threadId));
      }
      return { ok: true };
    }
    // info 读取线程进行中轮次的实时快照：渲染层切回仍在生成的会话且无本地缓冲时据此恢复
    case 'chat:liveTurn': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      // info 起点取运行态权威时刻，避免按首个事件时刻计时导致耗时偏短
      const runningStartedAt = getIdeRunningTurnSummaries().find(
        (item) => item.threadId === threadId,
      )?.startedAt;
      return { ok: true, liveTurn: readLiveTurnSnapshot(threadId, runningStartedAt) };
    }
    // info 侧路问答结果回填：按侧路轮读取一次性上下文（不写主会话历史）
    case 'chat:btwBackfill': {
      const threadId = asString(argAt(args, 0));
      const turnId = asString(argAt(args, 1));
      if (!threadId || !turnId) {
        return { ok: false, error: 'invalid-btw-backfill-payload' };
      }
      const text = readBtwBackfill(threadId, turnId);
      return text ? { ok: true, text } : { ok: false, error: 'btw-backfill-missing' };
    }
    // info 进程级暂停门：开启暂停（幂等；已暂停时返回当前态）
    case 'chat:pause': {
      // info 持有者=发起窗口：窗口销毁时由宿主强制释放，避免暂停泄漏
      const result = handlePauseRpcAction('pause', { holder: yunaWinId });
      pushIdeChatEvent(yunaWinId, { type: 'agent_pause_state', ...result });
      return result;
    }
    // info 进程级暂停门：解除暂停并唤醒全部驻留者（返回本次暂停时长）
    case 'chat:resume': {
      const result = handlePauseRpcAction('resume', { holder: yunaWinId });
      pushIdeChatEvent(yunaWinId, { type: 'agent_pause_state', ...result });
      return result;
    }
    // info 进程级暂停门：查询暂停态与驻留数（UI 显示「N 个任务已冻结」）
    case 'chat:pauseStatus': {
      return handlePauseRpcAction('pauseStatus', { holder: yunaWinId });
    }
    // info steer：运行中用户追加消息 → 唤醒转后台等待 + 空闲后续跑轮
    case 'chat:steer': {
      const positional = argAt(args, 0);
      const payload = positional && typeof positional === 'object'
        ? positional as Record<string, unknown>
        : undefined;
      const threadId = payload ? asString(payload.threadId) : asString(positional);
      const text = payload ? asString(payload.text) : asString(argAt(args, 1));
      const dshRequestId = (payload ? asString(payload.dshRequestId) : asString(argAt(args, 2))).trim();
      const parts = asParts(payload ? payload.parts : argAt(args, 3));
      if (!threadId || !text) {
        return { ok: false, error: 'invalid-steer-payload' };
      }
      // info 线程未运行时无前台等待可中断：渲染层回落到常规发送路径
      if (!isIdeChatRunning(threadId)) {
        return { ok: false, error: 'not-running' };
      }
      rememberThreadWin(threadId, yunaWinId);
      // info 用户显式 steer 即解除中止闸门（自主开轮恢复）
      clearAutoResumeFence(threadId);
      // info 用户 steer 即抢占：重置通用续跑计数并取消待派发定时
      resetGenericContinuation(threadId);
      // info 唤醒该线程全部在等 run_command 前台等待（无等待者时 no-op，仅续跑轮）
      fireSteer(threadId);
      // info steer 初始计量：入队即按估算门面给出初始占用（复用 tokenizer 估算缓存），
      // info 注入时经归因增量链路吸收该初始估算，不双算
      markThreadContextSteerPending(
        threadId,
        estimateHistoryTokens([{ role: 'system', content: text }], resolveThreadTokenContext(threadId)),
      );
      // info steer 消息以普通 user 消息入队，当前轮结束后经空闲泵派发续跑轮
      void enqueueFollowUpAndWaitIdle({
        kind: 'steer',
        threadId,
        text,
        ...(parts ? { parts } : {}),
        ...(dshRequestId ? { dshRequestId } : {}),
      });
      return { ok: true, queued: true };
    }
    // info 团队计划审批响应（resolve 编排器挂起）
    case 'team:planApprovalRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const proposalId = asString(payload.proposalId);
      if (!proposalId) {
        return { ok: false, error: 'invalid-proposal-id' };
      }
      const resolved = respondTeamPlanApproval(
        proposalId,
        payload.approved === true,
        typeof payload.feedbackText === 'string' ? payload.feedbackText : undefined,
      );
      return { ok: resolved, ...(resolved ? {} : { error: 'proposal-not-pending' }) };
    }
    // info 挂起交互门查询（跨线程切换/窗口重载恢复审批卡的数据源；resolve/中止后自动移除）
    // info SP-1：合并活 waiter 与快照恢复态门（interrupted 标注），渲染层据此区分可操作门与恢复门
    case 'chat:pendingInteractions': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      return {
        ok: true,
        items: mergePendingInteractionSources(
          listPendingInteractionsForThread(threadId),
          readSnapshot().pendingInteractions[threadId] ?? [],
        ),
      };
    }
    // info 工具审批响应（解锁 agentInteractionCore 挂起的审批等待；未命中走快照恢复态门续跑）
    case 'agent:toolApprovalRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const approvalId = asString(payload.approvalId);
      if (!approvalId) {
        return { ok: false, error: 'invalid-approval-id' };
      }
      // info 审批作用域（session=本会话内同类操作免审批；缺省 once 仅本次生效）
      const scope = payload.scope === 'session' ? ('session' as const) : undefined;
      const resolved = resolveToolApproval(approvalId, payload.approved === true, scope);
      if (resolved) {
        return { ok: true };
      }
      return respondRestoredGate('tool_approval', approvalId, payload, 'approval-not-pending');
    }
    // info cfg:// 写审批回执（三态 once/session/deny；解锁 cfg 审批等待）
    case 'agent:cfgApprovalRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const approvalId = asString(payload.approvalId);
      const rawDecision = asString(payload.decision);
      const decision: CfgApproval | null =
        rawDecision === 'once' || rawDecision === 'session' || rawDecision === 'deny'
          ? rawDecision
          : null;
      if (!approvalId || !decision) {
        return { ok: false, error: 'invalid-cfg-approval' };
      }
      return { ok: resolveCfgApproval(approvalId, decision) };
    }
    // info cfg:// 待审批查询（无线程过滤：cfg 等待器为进程级；供 E2E/外部回执轮询）
    case 'cfg:pendingApprovals': {
      return { ok: true, items: listPendingCfgApprovals().map((approvalId) => ({ approvalId })) };
    }
    // info ask 表单响应（解锁 ask 工具挂起；未命中走快照恢复态门续跑）
    case 'agent:userInputRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const requestId = asString(payload.requestId);
      if (!requestId) {
        return { ok: false, error: 'invalid-request-id' };
      }
      const resolved = resolveUserInput(requestId, {
        data: payload.data,
        optionNotes: payload.optionNotes,
        timedOut: payload.timedOut,
        aborted: payload.aborted,
      });
      if (resolved === 'resolved') {
        return { ok: true };
      }
      // info 表单校验未通过：等待器仍在，返回可重试错误让前端保留卡片
      if (resolved === 'invalid') {
        return { ok: false, error: 'invalid-answer', retryable: true };
      }
      return respondRestoredGate('user_input', requestId, payload, 'request-not-pending');
    }
    // info 计划提问响应（解锁计划模式提问等待；未命中走快照恢复态门续跑）
    case 'plan:toolQuestionRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const requestId = asString(payload.requestId);
      if (!requestId) {
        return { ok: false, error: 'invalid-request-id' };
      }
      const resolved = resolvePlanQuestion(
        requestId,
        asString(payload.answerText),
        payload.skipped === true,
      );
      if (resolved) {
        return { ok: true };
      }
      return respondRestoredGate('plan_question', requestId, payload, 'request-not-pending');
    }
    // info 错误上限恢复响应（解锁连续失败门等待；未命中走快照恢复态门续跑）
    case 'agent:mistakeLimitRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const recoveryId = asString(payload.recoveryId);
      const action = asString(payload.action);
      if (!recoveryId || !['continue', 'stop', 'hint'].includes(action)) {
        return { ok: false, error: 'invalid-recovery-payload' };
      }
      // info hint 截断防直灌：hint 会作为用户补充说明进入模型历史，超长文本无意义且挤占预算
      const rawHint = asString(payload.hint);
      const hint = rawHint ? rawHint.slice(0, 2000) : rawHint;
      const resolved = resolveMistakeLimit(
        recoveryId,
        action as 'continue' | 'stop' | 'hint',
        hint,
      );
      if (resolved) {
        return { ok: true };
      }
      return respondRestoredGate(
        'mistake_limit',
        recoveryId,
        { ...payload, hint },
        'recovery-not-pending',
      );
    }
    // info 首包预警决策响应（解锁流首包预警门等待；未命中走快照恢复态门续跑）
    case 'agent:firstChunkGateRespond': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const gateId = asString(payload.gateId);
      const action = asString(payload.action);
      if (!gateId || !['continue', 'stop'].includes(action)) {
        return { ok: false, error: 'invalid-first-chunk-gate-payload' };
      }
      const resolved = resolveFirstChunkGate(
        gateId,
        action as 'continue' | 'stop',
      );
      if (resolved) {
        return { ok: true };
      }
      return respondRestoredGate('first_chunk_gate', gateId, payload, 'gate-not-pending');
    }
    // info 内置团队专家目录
    case 'team:getBuiltinCatalog': {
      const catalog = await getBuiltinCatalogPayload();
      return catalog;
    }
    // info 线程可回滚快照列表（渲染层补丁面板回滚入口判定）
    case 'agent:hasSnapshots': {
      const tid = asString(argAt(args, 0));
      const paths = tid ? listSnapshotPaths(tid) : [];
      return { ok: true, hasAny: paths.length > 0, paths };
    }
    // info 应用单个 diff chunk（从 chunk 头解析 relPath，以快照原内容为基准应用）
    case 'agent:applyDiffChunk': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const tid = asString(payload.threadId);
      const chunk = asString(payload.chunk);
      if (!tid || !chunk) {
        return { ok: false, error: 'invalid-apply-payload', applied: [], failed: [] };
      }
      const relPath = extractDiffRelPath(chunk);
      if (!relPath) {
        return {
          ok: false,
          error: 'relpath-not-found-in-diff',
          applied: [],
          failed: [{ path: '(unknown)', reason: 'relpath-not-found-in-diff' }],
        };
      }
      // info 快照登记/兜底应用按线程工作区根解析（多窗口下不同线程可属不同工作区）
      const snapshotRoot = resolveThreadWorkspaceRoot(readSnapshot(), tid, yunaWinId);
      const r = await applyChunkToWorkspace(tid, relPath, chunk, snapshotRoot);
      if (r.ok) {
        // info 行数增量统计（单 hunk 成功路径；成功不写对话脚注）
        const { add, del } = countDiffLineDelta(chunk);
        recordAgentLineDelta(Date.now(), add, del);
      } else {
        // info 失败路径写脚注（失败项在对话内可见）
        appendApplyFootnoteToLastAssistant(tid, [
          { path: relPath, reason: r.error ?? 'apply-failed' },
        ]);
      }
      return r.ok
        ? { ok: true, applied: [relPath], failed: [], cleared: r.ok }
        : { ok: false, applied: [], failed: [{ path: relPath, reason: r.error ?? 'apply-failed' }] };
    }
    // info 单 hunk 接受（accept 状态机）：仅推进快照基线不写盘，
    // info 磁盘已含全部变更（git diff 驱动审阅）时逐 hunk 推进互不覆盖
    case 'agent:acceptFileHunk': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const tid = asString(payload.threadId);
      const chunk = asString(payload.chunk);
      const relPath = asString(payload.relPath) || extractDiffRelPath(chunk);
      if (!tid || !chunk || !relPath) {
        return { ok: false, error: 'invalid-apply-payload', cleared: false };
      }
      const r = await acceptFileHunkInWorkspace(tid, relPath, chunk);
      return r.ok
        ? { ok: true, cleared: r.cleared ?? false }
        : { ok: false, error: r.error ?? 'apply-failed', cleared: false };
    }
    // info 单 hunk 撤销：逆补丁作用于当前磁盘内容（currentText 套用 reversed）；
    // 旧实现复用 applyChunkToWorkspace 把逆补丁打到快照基线上，含 +/- 行的 hunk 必然校验失败
    case 'agent:revertFileHunk': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const tid = asString(payload.threadId);
      const chunk = asString(payload.chunk);
      if (!tid || !chunk) {
        return { ok: false, error: 'invalid-revert-payload' };
      }
      const relPath = extractDiffRelPath(chunk);
      if (!relPath) {
        return { ok: false, error: 'relpath-not-found-in-diff' };
      }
      const inverse = buildInverseUnifiedDiff(chunk);
      const r = await revertFileHunkInWorkspace(tid, relPath, inverse);
      return r.ok
        ? { ok: true, cleared: r.cleared ?? false }
        : { ok: false, error: r.error ?? 'revert-failed' };
    }
    // info 批量应用 diff chunks（逐条应用，互不影响）
    case 'agent:applyDiffChunks': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const tid = asString(payload.threadId);
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (!tid || items.length === 0) {
        return { ok: false, error: 'invalid-apply-payload', applied: [], failed: [], succeededIds: [] };
      }
      // info 快照登记/兜底应用按线程工作区根解析（多窗口下不同线程可属不同工作区）
      const snapshotRoot = resolveThreadWorkspaceRoot(readSnapshot(), tid, yunaWinId);
      const applied: string[] = [];
      const failed: Array<{ path: string; reason: string }> = [];
      const succeededIds: string[] = [];
      for (const item of items) {
        const rec = (item ?? {}) as Record<string, unknown>;
        const chunk = asString(rec.chunk);
        const relPath = extractDiffRelPath(chunk);
        if (!relPath) {
          // info path 占位：缺 id 用 (invalid)，无法解析路径用 (unknown)
          failed.push({
            path: typeof rec.id === 'string' && rec.id ? rec.id : '(invalid)',
            reason: 'relpath-not-found-in-diff',
          });
          continue;
        }
        const r = await applyChunkToWorkspace(tid, relPath, chunk, snapshotRoot);
        if (r.ok) {
          applied.push(relPath);
          if (typeof rec.id === 'string') {
            succeededIds.push(rec.id);
          }
          // info 行数增量统计（批量成功路径；成功不写对话脚注）
          const { add, del } = countDiffLineDelta(chunk);
          recordAgentLineDelta(Date.now(), add, del);
        } else {
          failed.push({ path: relPath, reason: r.error ?? 'apply-failed' });
        }
      }
      // info 批量失败汇总脚注（单条汇总，成功项不进脚注）
      appendApplyFootnoteToLastAssistant(tid, failed);
      return { ok: failed.length === 0, applied, failed, succeededIds };
    }
    // info 保留整轮变更（快照清除、不回滚）；hadSnapshots 为返回形状字段
    case 'agent:keepLastTurn': {
      const tid = asString(argAt(args, 0));
      if (!tid) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const hadSnapshots = listSnapshotPaths(tid).length > 0;
      await keepSnapshots(tid);
      return { ok: true, hadSnapshots };
    }
    // info 保留单文件变更（hadSnapshot 为返回形状字段）
    case 'agent:keepFile': {
      const tid = asString(argAt(args, 0));
      const relPath = asString(argAt(args, 1));
      if (!tid || !relPath) {
        return { ok: false, error: 'invalid-payload' };
      }
      const normalized = relPath.replace(/\\/g, '/');
      const hadSnapshot = listSnapshotPaths(tid).includes(normalized);
      await keepSnapshots(tid, relPath);
      return { ok: true, hadSnapshot };
    }
    // info 回滚整轮（全部条目写回原内容）
    case 'agent:revertLastTurn': {
      const tid = asString(argAt(args, 0));
      if (!tid) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const r = await revertAllToSnapshot(tid);
      return r.ok
        ? { ok: true, reverted: r.reverted }
        : { ok: false, reverted: r.reverted, error: r.error };
    }
    // info 回滚单文件
    case 'agent:revertFile': {
      const tid = asString(argAt(args, 0));
      const relPath = asString(argAt(args, 1));
      if (!tid || !relPath) {
        return { ok: false, error: 'invalid-payload' };
      }
      const r = await revertFileToSnapshot(tid, relPath);
      return { ok: r.ok, reverted: r.reverted, ...(r.error ? { error: r.error } : {}) };
    }
    // info 读取文件快照原内容（侧栏快照 diff 预览）
    case 'agent:getFileSnapshot': {
      const tid = asString(argAt(args, 0));
      const relPath = asString(argAt(args, 1));
      if (!tid || !relPath) {
        return { ok: false, error: 'invalid-payload' };
      }
      const snap = getSnapshotPreviousContent(tid, relPath);
      return { ok: true, ...snap };
    }
    // info 种子快照（渲染层手动登记已知原内容）
    case 'agent:seedFileSnapshot': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const tid = asString(payload.threadId);
      const relPath = asString(payload.relPath);
      if (!tid || !relPath) {
        return { ok: false, error: 'invalid-payload' };
      }
      const content =
        typeof payload.content === 'string' ? payload.content : null;
      // info diff 透传：逆补丁还原变更前基线，revert/accept 状态机才有正确基准
      const diff = typeof payload.diff === 'string' ? payload.diff : undefined;
      // info 种子快照按线程工作区根解析（多窗口下不同线程可属不同工作区）
      const snapshotRoot = resolveThreadWorkspaceRoot(readSnapshot(), tid, yunaWinId);
      return seedSnapshot(tid, relPath, content, diff, snapshotRoot);
    }
    // info 从指定用户消息重发（截断后续消息后重新派发）
    case 'chat:editResend': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const visibleIndex = Number(payload.visibleIndex);
      // info 稳定锚点：优先按落库消息 id 定位，索引仅作兼容回退
      const messageId = asString(payload.messageId);
      const text = asString(payload.text);
      if (!threadId || (!messageId && (!Number.isInteger(visibleIndex) || visibleIndex < 0))) {
        return { ok: false, error: 'invalid-resend-payload' };
      }
      // info 与 chat:send 相同运行中守卫：进行中重发会截断历史造成孤儿消息/乱序（含团队/终端 ACP）
      if (isThreadBusyIncludingAcp(threadId)) {
        return { ok: false, error: 'chat-in-flight' };
      }
      const snapshot = readSnapshot();
      const history = snapshot.messages[threadId];
      // info 区分「会话不存在」与「消息锚点失效」：停止/压缩后列表索引漂移不应误报会话删除
      const threadExists = snapshot.threads.some((t) => t.id === threadId);
      if (!history || history.length === 0) {
        return { ok: false, error: threadExists ? 'resend-anchor-invalid' : 'thread-not-found' };
      }
      let resolvedIndex = -1;
      if (messageId) {
        resolvedIndex = history.findIndex((m) => m.id === messageId && m.role === 'user');
        if (resolvedIndex < 0) {
          return { ok: false, error: 'resend-anchor-invalid' };
        }
      } else if (Number.isInteger(visibleIndex) && visibleIndex >= 0 && visibleIndex < history.length) {
        resolvedIndex = visibleIndex;
      }
      if (resolvedIndex < 0 || history[resolvedIndex]?.role !== 'user') {
        return { ok: false, error: 'resend-anchor-invalid' };
      }
      // info aside 投递消息不可作为重发起点：防止任何渲染层路径从后台任务卡片处截断存储、销毁投递与 meta
      if (history[resolvedIndex]?.meta?.asyncJob) {
        return { ok: false, error: 'resend-target-is-aside' };
      }
      // info 特性信封解析：非法信封返回可区分错误（先于截断，不破坏历史、不静默降级为 app）
      const featureEnvelope = extractFeatureTurnInput(payload);
      if (!featureEnvelope.ok) {
        return { ok: false, error: `invalid-feature-envelope:${featureEnvelope.error}` };
      }
      // info 截断到重发用户消息之前，再写入新的用户消息（dispatchTurn 不重复追加）
      const nextHistory = history.slice(0, resolvedIndex);
      const dshRequestId = asString(payload.dshRequestId).trim();
      const resentMessage: IdeChatMessage = {
        id: createIdeChatMessageId('user'),
        role: 'user',
        content: text,
        ...(dshRequestId ? { dshRequestId } : {}),
        ...(asParts(payload.parts) ? { parts: asParts(payload.parts) } : {}),
      };
      nextHistory.push(resentMessage);
      snapshot.messages[threadId] = nextHistory;
      // info 重发截断后压缩基线失效：旧 summarizedUpTo 可能指向已删除的消息，删除缓存强制下轮重新生成摘要
      delete snapshot.compactState[threadId];
      // info 重发截断使旧前缀指纹失效：同步清理压缩复用快照
      delete snapshot.compactionReuse[threadId];
      // info 重发即对话边界：作废本线程的异步投递代次。
      // info 截断前的后台任务属于旧对话前缀，其回执不得再进入新对话的模型上下文，
      // info 否则模型会对着旧 job 的输出重新决策（重写前启动的旧 job 回执影响模型输出）。
      // info 语义：取消运行中的旧任务 + 丢弃待投递/待折入/待派发的回执。
      resetAsyncDeliveryForThread(threadId, '用户重写了对话');
      // info 记忆抽取基线漂移修复：extractedAt 钳到截断后长度（差值变负会长期抑制抽取），
      // toolCallsSince 按截断后消息重算；hasExtracted 保留防重复抽取
      const memory = snapshot.memoryState[threadId];
      if (memory) {
        snapshot.memoryState[threadId] = {
          hasExtracted: memory.hasExtracted,
          extractedAt: Math.min(memory.extractedAt, nextHistory.length),
          toolCallsSince: countToolCallMarkers(nextHistory),
        };
      }
      // info 重发视作线程活跃：同步 updatedAt 使列表排序前置
      const thread = snapshot.threads.find((t) => t.id === threadId);
      if (thread) {
        thread.updatedAt = Date.now();
      }
      // info 非破坏分叉落盘须先于快照镜像入队：先追加分叉 entry + 新用户消息（历史全量保留；
      // info messages[threadId] 为派生投影），再由 writeSnapshot 的镜像同步按 id 去重吸收，避免新消息被先挂到旧 leaf 尾部重复写入
      persistBranchEntry(threadId, history, resolvedIndex, resentMessage);
      writeSnapshot(snapshot);
      // info 与 chat:send 相同 mode 分流：团队会话重发走团队编排器
      if (asString(payload.mode) === 'team') {
        return dispatchTeamTurn(
          yunaWinId,
          threadId,
          text,
          payload,
          featureEnvelope.value,
          resentMessage.id,
        );
      }
      return dispatchTurn(yunaWinId, threadId, text, payload, featureEnvelope.value);
    }
    // info 保存 plan markdown 文件（有工作区时落 <ws>/.yuna/plans/（read_file 可达，
    // info 工作区计划目录语义）；无工作区回退 userData；文件名剥离路径段防穿越）
    case 'plan:save': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      // info 文件名清洗：剥路径后替换 Windows 保留字符并限制长度
      const filename =
        path
          .basename(asString(payload.filename))
          .trim()
          .replace(/[<>:"/\\|?*]/g, '_')
          .slice(0, 120) || `plan-${Date.now()}.md`;
      const content = asString(payload.content);
      if (!content) {
        return { ok: false, error: 'invalid-plan-save-payload' };
      }
      // info 工作区计划目录优先（payload.workspaceRoot 由渲染层透传；无效时回退 userData）
      const wsCandidate = asString(payload.workspaceRoot).trim();
      const planDir =
        wsCandidate && isValidWorkspaceDir(wsCandidate)
          ? path.join(wsCandidate, '.yuna', 'plans')
          : getPlanDir();
      try {
        await fs.mkdir(planDir, { recursive: true });
        const target = path.join(planDir, filename);
        await fs.writeFile(target, content, 'utf-8');
        return { ok: true, path: target, relPath: `${PLAN_RELPATH_PREFIX}${filename}` };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    // info plan 虚拟路径写入（persistPlanDraft 编辑已有 plan 的回写路径）
    case 'plan:writeFileRel': {
      const relPath = asString(argAt(args, 0));
      const content = asString(argAt(args, 1));
      if (!relPath.startsWith(PLAN_RELPATH_PREFIX) || !content) {
        return { ok: false, error: 'invalid-plan-write-payload' };
      }
      try {
        await fs.mkdir(getPlanDir(), { recursive: true });
        const target = path.join(getPlanDir(), path.basename(relPath));
        await fs.writeFile(target, content, 'utf-8');
        return { ok: true, path: target, relPath };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    // info plan 文件读取（仅限虚拟路径映射到 plan 目录内，越界拒绝）
    case 'plan:readFile': {
      const relPath = asString(argAt(args, 0));
      if (!relPath.startsWith(PLAN_RELPATH_PREFIX)) {
        return { ok: false, error: 'invalid-plan-read-payload' };
      }
      try {
        const target = path.join(getPlanDir(), path.basename(relPath));
        const content = await fs.readFile(target, 'utf-8');
        return { ok: true, content };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    // info DSH 官方文件上传桥：由主进程按签发身份读取字节，并绑定到精确 IDE Agent。
    // info 读取指定线程的连续持久事件窗口；日志是唯一权威，损坏时拒绝返回空页。
    case 'dsh:readSessionEvents': {
      let request: ReturnType<typeof parseDshSessionEventPageRequest>;
      try {
        request = parseDshSessionEventPageRequest(argAt(args, 0));
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'invalid-session-event-page-query',
        };
      }
      const snapshot = readSnapshot();
      if (!snapshot.threads.some(thread => thread.id === request.threadId)) {
        return { ok: false, error: 'thread-not-found' };
      }
      try {
        const log = readDshSessionLog({
          events: snapshot.dshSessionEvents ?? {},
          issues: snapshot.dshSessionEventIssues ?? {},
        }, request.threadId);
        return { ok: true, window: createDshSessionEventPage(log, request) };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : 'dsh-session-event-log-invalid',
        };
      }
    }
    // info DSH 官方 sessionProjections：读取 root 已注册 projection 的客户端 wire 值。
    case 'dsh:readSessionProjections': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const keys = Array.isArray(payload.keys)
        ? payload.keys.filter((key): key is string => typeof key === 'string' && key.length > 0)
        : undefined;
      if (!threadId || (keys !== undefined && keys.length > 200)) {
        return { ok: false, error: 'invalid-session-projection-request' };
      }
      if (!readSnapshot().threads.some(thread => thread.id === threadId)) {
        return { ok: false, error: 'thread-not-found' };
      }
      const service = getRootCtx()?.get('sessionProjections') as {
        getProjections?: (session: unknown, keys?: readonly string[]) => { values?: Record<string, unknown> };
      } | undefined;
      if (typeof service?.getProjections !== 'function') {
        return { ok: false, error: 'session-projections-unavailable' };
      }
      try {
        const snapshot = service.getProjections(getDshAgentFacade(threadId).session, keys);
        return { ok: true, values: snapshot.values ?? {} };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : 'session-projections-failed' };
      }
    }
    // info DSH 公开 Session.command：执行完整命令行并返回是否匹配真实命令定义。
    case 'dsh:executeSessionCommand': {
      const payload = argAt(args, 0);
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
        return {
          ok: false,
          error: 'invalid-session-command-request',
          message: 'session command request must be an object',
        };
      }
      const request = payload as Record<string, unknown>;
      if (Object.keys(request).length !== 2 || typeof request.threadId !== 'string'
        || request.threadId.length === 0 || typeof request.line !== 'string') {
        return {
          ok: false,
          error: 'invalid-session-command-request',
          message: 'session command request requires only threadId and line strings',
        };
      }
      const snapshot = readSnapshot();
      if (!snapshot.threads.some(thread => thread.id === request.threadId)) {
        return { ok: false, error: 'session-not-found', message: 'session does not exist' };
      }
      try {
        const result = await executeCordisCommandLineBridge(request.threadId, request.line);
        return { ok: true, matched: result.matched };
      } catch (error) {
        return {
          ok: false,
          error: 'session-command-failed',
          message: error instanceof Error ? error.message : String(error),
        };
      }
    }
    case 'dsh:uploadFile': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const requestId = asString(payload.requestId).trim();
      const threadId = asString(payload.threadId).trim();
      const attachmentId = asString(payload.attachmentId).trim();
      const cwd = asString(payload.cwd).trim();
      if (!requestId || !threadId || !attachmentId) {
        return { ok: false, error: 'invalid-file-upload-request' };
      }
      try {
        const result = await uploadYunaDshFileRequest({
          requestId,
          threadId,
          attachmentId,
          ...(cwd ? { cwd } : {}),
        });
        return { ok: true, receiptId: result.receiptId, file: result.file };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof DshFileUploadError ? error.code : 'dsh-file-upload-failed',
          ...(error instanceof Error ? { message: error.message } : {}),
        };
      }
    }
    case 'dsh:asyncJobs': {
      const payload = argAt(args, 0);
      const result = await handleAsyncJobRpc(
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? payload as import('./asyncJobRpc').IdeAsyncJobRpcReq
          : {},
      );
      return { ...result };
    }
    // info 取消正在进行的 DSH 文件上传；取消与组件卸载重复调用均保持幂等。
    case 'dsh:cancelUpload': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const requestId = asString(payload.requestId).trim();
      if (!requestId) {
        return { ok: false, error: 'invalid-file-upload-request' };
      }
      return { ok: true, cancelled: cancelYunaDshFileUploadRequest(requestId) };
    }
    // info DSH 官方附件读取：只按主进程签发的附件身份读取，绝不接受任意路径。
    case 'dsh:readAttachment': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const attachment = payload.attachment && typeof payload.attachment === 'object'
        ? payload.attachment as Record<string, unknown>
        : null;
      const attachmentId = attachment && typeof attachment.attachmentId === 'string'
        ? attachment.attachmentId.trim()
        : '';
      if (!attachmentId || !attachment) {
        return { ok: false, error: 'invalid-attachment-request' };
      }
      const stored = await readYunaAttachmentByIdentity(getYunaAttachmentDir(), attachmentId);
      if (!stored) return { ok: false, error: 'attachment-not-found' };
      if (stored.bytes.length > COMPOSER_ATTACH_MAX_BYTES) {
        return { ok: false, error: 'attachment-too-large' };
      }
      const declaredMediaType = typeof attachment.mediaType === 'string' ? attachment.mediaType : '';
      let actualMediaType = '';
      if (stored.bytes.subarray(0, 8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) actualMediaType = 'image/png';
      else if (stored.bytes.length >= 3 && stored.bytes[0] === 0xff && stored.bytes[1] === 0xd8 && stored.bytes[2] === 0xff) actualMediaType = 'image/jpeg';
      else if (stored.bytes.subarray(0, 6).toString('ascii') === 'GIF87a' || stored.bytes.subarray(0, 6).toString('ascii') === 'GIF89a') actualMediaType = 'image/gif';
      else if (stored.bytes.subarray(0, 4).toString('ascii') === 'RIFF' && stored.bytes.subarray(8, 12).toString('ascii') === 'WEBP') actualMediaType = 'image/webp';
      if (!actualMediaType || (declaredMediaType && declaredMediaType !== actualMediaType)) {
        return { ok: false, error: 'attachment-media-type-mismatch' };
      }
      const bytes = attachment.bytes;
      if (typeof bytes !== 'number' || bytes !== stored.bytes.length) {
        return { ok: false, error: 'attachment-size-mismatch' };
      }
      const verified = {
        ...attachment,
        attachmentId,
        mediaType: actualMediaType,
        bytes: stored.bytes.length,
        ...(typeof attachment.name === 'string' && attachment.name.trim()
          ? { name: stored.name }
          : {}),
      };
      return { ok: true, attachment: verified, data: stored.bytes.toString('base64') };
    }
    // info 开始分段上传 composer 附件，避免大文件在渲染层转 base64
    case 'workspace:beginAttachmentUpload': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const fileName = asString(payload.fileName).trim() || 'attachment';
      try {
        return await beginComposerAttachmentUpload(fileName);
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'attachment-upload-failed' };
      }
    }
    // info 追加 composer 附件二进制分块
    case 'workspace:appendAttachmentUpload': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const uploadId = asString(payload.uploadId).trim();
      if (!uploadId) return { ok: false, error: 'upload-not-found' };
      return appendComposerAttachmentUpload(uploadId, payload.chunkBase64);
    }
    // info 完成 composer 附件上传并原子发布
    case 'workspace:finishAttachmentUpload': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const uploadId = asString(payload.uploadId).trim();
      if (!uploadId) return { ok: false, error: 'upload-not-found' };
      return finishComposerAttachmentUpload(uploadId);
    }
    // info 取消 composer 附件上传并清理临时文件
    case 'workspace:cancelAttachmentUpload': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      return cancelComposerAttachmentUpload(asString(payload.uploadId).trim());
    }
    // info 保存 composer 附件（粘贴/选择上传；写附件目录返回虚拟 relPath）
    case 'workspace:saveAttachment': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const base64 = asString(payload.base64);
      const fileName = path.basename(asString(payload.fileName)).trim() || 'attachment';
      if (!base64) {
        return { ok: false, error: 'invalid-attachment-payload' };
      }
      const buf = Buffer.from(base64, 'base64');
      // info 空 buffer 拒绝（非法 base64 解码 0 字节会写出空文件）+ 8MB 上限
      if (buf.length === 0) {
        return { ok: false, error: 'empty' };
      }
      if (buf.length > COMPOSER_ATTACH_MAX_BYTES) {
        return { ok: false, error: 'too-large' };
      }
      try {
        // info 粘贴/上传附件落 yuna 独立附件目录（文件名消毒/防碰撞/越界守卫由原语承担）
        const attachmentDir = getYunaAttachmentDir();
        const relPath = await writeYunaAttachmentBuffer(attachmentDir, buf, fileName);
        const identity = await issueYunaAttachmentIdentity(attachmentDir, relPath, fileName);
        // info 图片附件探测元数据附在响应（非图片/解析失败不带该字段）
        const imageMeta = await probeImageMeta(buf, relPath);
        return {
          ok: true,
          relPath,
          ...identity,
          ...(imageMeta ? { imageMeta } : {}),
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    // info 拖拽外部文件引用（拷贝进附件目录，避免 agent 直接依赖原始路径）
    case 'workspace:resolveDroppedFile': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const fullPath = asString(payload.fullPath);
      if (!fullPath) {
        return { ok: false, error: 'invalid-dropped-file-payload' };
      }
      // info isFile 预检（not-file 拒绝）：目录/不存在路径直接 copyFile 会报原始 fs 错误
      try {
        const st = await fs.stat(fullPath);
        if (!st.isFile()) {
          return { ok: false, error: 'not-file' };
        }
      } catch {
        return { ok: false, error: 'not-file' };
      }
      try {
        // info 拖拽文件拷贝进 yuna 独立附件目录（拖拽图片文件探测元数据附在响应）
        const attachmentDir = getYunaAttachmentDir();
        const relPath = await copyYunaDroppedFile(attachmentDir, fullPath);
        const identity = await issueYunaAttachmentIdentity(
          attachmentDir,
          relPath,
          path.basename(fullPath),
        );
        const imageMeta = isImagePath(fullPath)
          ? await probeImageMetaFromPath(fullPath, relPath)
          : null;
        return {
          ok: true,
          relPath,
          ...identity,
          ...(imageMeta ? { imageMeta } : {}),
        };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    // info 显式计划批准：只有记录过批准路径/标题的载荷才允许注入执行参考
    case 'plan:approve': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const path = asString(payload.path).trim();
      const title = asString(payload.title).trim();
      if (!threadId || (!path && !title)) {
        return { ok: false, error: 'invalid-plan-approval-payload' };
      }
      appendPlanApproval(threadId, {
        mode: 'none',
        ...(path ? { approvedPlanFilePath: path } : {}),
        ...(title ? { approvedPlanTitle: title } : {}),
      });
      return { ok: true };
    }
    // info 计划暂停：旧批准失效并关闭待审计划提问（离开计划模式时调用）
    case 'plan:pause': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      appendPlanApproval(threadId, { mode: 'plan_paused' });
      cancelPlanQuestionsForThread(threadId);
      return { ok: true };
    }
    // info 结构化 plan 落库（每线程保留最新一份，宽松承载渲染层结构）
    case 'plan:saveStructured': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const plan = payload.plan;
      if (!threadId || !plan || typeof plan !== 'object') {
        return { ok: false, error: 'invalid-plan-structured-payload' };
      }
      const snapshot = readSnapshot();
      snapshot.plans[threadId] = plan as IdeThreadPlan;
      writeSnapshot(snapshot);
      return { ok: true };
    }
    // info 读取线程 plan（含 sourcePath/sourceRelPath 供编辑器定位与执行标记；无 plan 时返回 ok:false）
    case 'threads:getPlan': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const snapshot = readSnapshot();
      const plan = snapshot.plans[threadId];
      return plan
        ? { ok: true, plan }
        : { ok: false, error: 'plan-not-found' };
    }
    // info 已执行 plan 的 pathKey 列表（空 threadId 拒绝）
    case 'threads:getExecutedPlanKeys': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const snapshot = readSnapshot();
      return { ok: true, keys: snapshot.executedPlanKeys[threadId] ?? [] };
    }
    // info 标记 plan 已执行（pathKey 归一与渲染层 planExecutedKey 同形态：trim + 小写 + 统一分隔符，防大小写变体重复入库）
    case 'threads:markPlanExecuted': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const pathKey = asString(payload.pathKey)
        .trim()
        .replace(/\\/g, '/')
        .toLowerCase();
      if (!threadId || !pathKey) {
        return { ok: false, error: 'invalid-plan-executed-payload' };
      }
      const snapshot = readSnapshot();
      const keys = snapshot.executedPlanKeys[threadId] ?? [];
      if (!keys.includes(pathKey)) {
        snapshot.executedPlanKeys[threadId] = [...keys, pathKey];
        writeSnapshot(snapshot);
      }
      return { ok: true };
    }
    // info Token 用量统计（面板数据源；按渲染层统计开关与数据目录设置返回）
    case 'usageStats:get': {
      const setting = readIdeUsageStatsSetting();
      if (!setting.enabled) {
        return { ok: false, reason: 'disabled' };
      }
      const dataDir = setting.dataDir.trim();
      if (!dataDir) {
        return { ok: false, reason: 'no-directory' };
      }
      return {
        ok: true,
        dataDir,
        agentLineByDay: readAgentLineByDay(),
        tokenEvents: readIdeUsageEvents(),
      };
    }
    // info 桌宠费用内核：按会话聚合费用（价目取桌宠设置 pricing；统计关闭返回 disabled）
    case 'usageStats:threadCost': {
      const setting = readIdeUsageStatsSetting();
      if (!setting.enabled) {
        return { ok: false, reason: 'disabled' };
      }
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = typeof payload.threadId === 'string' ? payload.threadId : '';
      if (!threadId) {
        return { ok: false, error: 'invalid-threadId' };
      }
      const fromMs = typeof payload.fromMs === 'number' ? payload.fromMs : 0;
      const toMs = typeof payload.toMs === 'number' ? payload.toMs : Date.now() + 1;
      const events = readIdeUsageEvents();
      const settings = getPetSettingsStore().getSettings();
      const pricing = settings.pricing;
      const ctx = buildPeakContext(settings);
      const summary = aggregateThreadUsage(events, threadId, fromMs, toMs, pricing, ctx);
      // info 本轮费用：最近一轮主轮/失败轮（不含预热与子代理），供费用浮框「本轮」行展示
      const lastTurn = aggregateLastTurnUsage(events, threadId, fromMs, toMs, pricing, ctx);
      // info fork 基线：从会话 header 原样透传（旧会话/非 fork 缺省），统计口径保持不变
      const forkBaseline = await readThreadForkBaseline(threadId);
      return { ok: true, summary, lastTurn, ...(forkBaseline ? { forkBaseline } : {}) };
    }
    // info 范围用量（小时 rollup + 脏小时回扫；面板区间指标数据源）
    case 'usageStats:range': {
      const setting = readIdeUsageStatsSetting();
      if (!setting.enabled) {
        return { ok: false, reason: 'disabled' };
      }
      if (!setting.dataDir.trim()) {
        return { ok: false, reason: 'no-directory' };
      }
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const fromMs = typeof payload.fromMs === 'number' ? payload.fromMs : Number.NaN;
      const toMs = typeof payload.toMs === 'number' ? payload.toMs : Number.NaN;
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
        return { ok: false, error: 'invalid-range' };
      }
      const scope = asString(payload.scope).trim();
      const outcome = await queryUsageStatsRange({
        fromMs,
        toMs,
        ...(scope ? { scope } : {}),
        refresh: payload.refresh === true,
        ...(typeof payload.timeoutMs === 'number' && Number.isFinite(payload.timeoutMs)
          ? { timeoutMs: payload.timeoutMs }
          : {}),
        version: readUsageStatsVersion(),
      });
      if (outcome.result) {
        return {
          ok: true,
          fromMs,
          toMs,
          facts: outcome.result.facts,
          metrics: outcome.result.metrics,
          exact: outcome.result.exact,
          dirtyHours: outcome.result.dirtyHoursInRange,
          sideChannels: outcome.result.sideChannels,
          cache: outcome.status,
          stale: outcome.status === 'stale',
        };
      }
      return {
        ok: false,
        reason: outcome.status,
        ...(outcome.error instanceof Error ? { error: outcome.error.message } : {}),
      };
    }
    // info 停止范围用量查询（面板关闭/切换区间时释放查询作用域）
    case 'usageStats:rangeStop': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const scope = asString(payload.scope).trim();
      if (scope) {
        stopUsageStatsRange(scope);
      }
      return { ok: true };
    }
    // info 消耗统计视图（按全局币种聚合区间费用；只读，不写回用量事件）
    case 'usageStats:costDashboard': {
      const setting = readIdeUsageStatsSetting();
      if (!setting.enabled) {
        return { ok: false, reason: 'disabled' };
      }
      if (!setting.dataDir.trim()) {
        return { ok: false, reason: 'no-directory' };
      }
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const fromMs = typeof payload.fromMs === 'number' ? payload.fromMs : Number.NaN;
      const toMs = typeof payload.toMs === 'number' ? payload.toMs : Number.NaN;
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
        return { ok: false, error: 'invalid-range' };
      }
      const settings = getPetSettingsStore().getSettings();
      const ctx = buildPeakContext(settings);
      const scope = asString(payload.scope).trim() || 'default';
      // info 缓存键包含数据版本/价目/峰值上下文：任一变化即重算，避免旧价目残留
      const key = [
        fromMs,
        toMs,
        readUsageStatsVersion(),
        JSON.stringify(settings.pricing),
        JSON.stringify(ctx),
      ].join('|');
      const outcome = await queryCostDashboard(
        {
          events: readIdeUsageEvents(),
          fromMs,
          toMs,
          pricing: settings.pricing,
          ctx,
        },
        {
          key,
          scope,
          refresh: payload.refresh === true,
          ...(typeof payload.timeoutMs === 'number' && Number.isFinite(payload.timeoutMs)
            ? { timeoutMs: payload.timeoutMs }
            : {}),
        },
      );
      if (outcome.result) {
        return {
          ok: true,
          ...outcome.result,
          cache: outcome.status,
          stale: outcome.status === 'stale',
        };
      }
      return {
        ok: false,
        reason: outcome.status,
        ...(outcome.error instanceof Error ? { error: outcome.error.message } : {}),
      };
    }
    // info 停止消耗统计构建（看板关闭/切换区间时释放慢查询线程）
    case 'usageStats:costDashboardStop': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const scope = asString(payload.scope).trim();
      if (scope) {
        stopCostDashboardQuery(scope);
      }
      return { ok: true };
    }
    // info 逐会话缓存效果指标（核对 90-95% 命中率：hitRate=cacheRead/input）
    case 'usageStats:threadMetrics': {
      const threadId = asString(argAt(args, 0));
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      return { ok: true, metrics: computeThreadCacheMetrics(threadId) };
    }
    // info 指标核对：账本事件 vs 范围事实 / 主轮延迟 / 子代理 / 压缩 / 等待 / 浏览器，只读
    case 'metrics:audit': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const fromMs = typeof payload.fromMs === 'number' ? payload.fromMs : 0;
      const toMs = typeof payload.toMs === 'number' ? payload.toMs : Date.now() + 1;
      if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs > toMs) {
        return { ok: false, error: 'invalid-range' };
      }
      // info 账本口径：只取本线程且落在范围内的事件
      const usageEvents = readIdeUsageEvents()
        .filter((event) => event.at >= fromMs && event.at <= toMs)
        .filter((event) => event.threadId === undefined || event.threadId === threadId);
      const setting = readIdeUsageStatsSetting();
      // info 范围事实仅在统计开启时可比，关闭时由账本自身校验
      const facts = setting.enabled ? readUsageStatsRange(fromMs, toMs).facts : undefined;
      // info 延迟摘要按 usage 子对象展开为核对口径（缺失按 0，避免把子代理混入主轮）
      const latencyTurns = readRecentTurnLatency(threadId, 20).map((turn) => ({
        turnId: turn.turnId,
        inputTokens: turn.usage?.inputTokens ?? 0,
        outputTokens: turn.usage?.outputTokens ?? 0,
        cacheReadTokens: turn.usage?.cacheReadTokens ?? 0,
        cacheWriteTokens: turn.usage?.cacheWriteTokens ?? 0,
        outcome: turn.outcome,
      }));
      const report = buildMetricsAudit({
        threadId,
        usageEvents,
        ...(facts ? { facts } : {}),
        latencyTurns,
        counters: readMetricsCounters(),
        browser: readBrowserCommandMetrics(),
      });
      // info 连接面（LSP/SSH/DAP）错误归因与重连/降级指标：随指标核对一并暴露
      return { ok: report.ok, report, connections: readConnectionObservabilitySnapshot() };
    }
    // info 轮次耗时只读查询：last/recent（默认关闭时返回 null/空数组，不报错）
    case 'chat:latencyMetrics': {
      const raw = argAt(args, 0);
      const payload =
        typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
      const threadId = typeof raw === 'string' ? raw.trim() : asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-thread-id' };
      }
      const limitRaw = Number(payload.limit);
      const limit =
        Number.isFinite(limitRaw) && limitRaw > 0
          ? Math.min(20, Math.floor(limitRaw))
          : 20;
      return {
        ok: true,
        last: readLastTurnLatency(threadId),
        recent: readRecentTurnLatency(threadId, limit),
      };
    }
    // info 回退到指定消息：截断该消息之后的轮次，返回原 leaf 供撤销（POST 入参 {threadId, targetMessageId, newSession?}）
    case 'thread:rewind': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const targetMessageId = asString(payload.targetMessageId);
      if (!threadId || !targetMessageId) {
        return { ok: false, error: 'invalid-rewind-payload' };
      }
      // info 新会话语义：复制回退点（含）之前消息到新会话，源会话保持不变
      if (resolveRewindMode(payload) === 'new-session') {
        const forked = await forkThreadFromMessage(threadId, targetMessageId);
        return {
          ok: forked.ok,
          ...(forked.error ? { error: forked.error } : {}),
          ...(forked.id ? { newSessionId: forked.id } : {}),
          ...(forked.title ? { title: forked.title } : {}),
          newSession: true,
        };
      }
      const result = await rewindThreadToMessage(threadId, targetMessageId);
      return {
        ok: result.ok,
        ...(result.error ? { error: result.error } : {}),
        ...(result.report ? { report: result.report } : {}),
        ...(result.leafEntryId ? { leafEntryId: result.leafEntryId } : {}),
        ...(result.droppedCount !== undefined ? { droppedCount: result.droppedCount } : {}),
      };
    }
    // info 撤销回退：以记录的原 leaf 为父节点追加分支，恢复被截断视图（POST 入参 {threadId, leafEntryId}）
    case 'thread:restoreLeaf': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const leafEntryId = asString(payload.leafEntryId);
      if (!threadId || !leafEntryId) {
        return { ok: false, error: 'invalid-restore-leaf-payload' };
      }
      const result = await restoreThreadLeaf(threadId, leafEntryId);
      return {
        ok: result.ok,
        ...(result.error ? { error: result.error } : {}),
      };
    }
    // info 从指定消息分叉为新会话：复制该消息（含）之前的可见消息，沿用既有会话存储格式（POST 入参 {threadId, targetMessageId}）
    case 'thread:forkFrom': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const targetMessageId = asString(payload.targetMessageId);
      if (!threadId || !targetMessageId) {
        return { ok: false, error: 'invalid-fork-payload' };
      }
      return forkThreadFromMessage(threadId, targetMessageId);
    }
    // info 从摘要续聊（WS-AC4）：定位压缩分隔线重锚压缩边界前，恢复被压缩上下文（POST 入参 {threadId, dividerEntryId?}）
    case 'thread:resumeFromSummary': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      if (!threadId) {
        return { ok: false, error: 'invalid-resume-payload' };
      }
      const dividerEntryId = asString(payload.dividerEntryId).trim() || undefined;
      const result = await resumeThreadFromSummary(threadId, dividerEntryId);
      // info 回执落库（与 /rewind 相同命令结果形态；成功/失败文案进会话流并推送刷新）
      appendCompactCommandResult(
        yunaWinId,
        threadId,
        result.ok ? `已从摘要续聊：${result.report ?? ''}` : `从摘要续聊失败：${result.error ?? 'unknown'}`,
      );
      return {
        ok: result.ok,
        ...(result.error ? { error: result.error } : {}),
        ...(result.report ? { report: result.report } : {}),
      };
    }
    // info 语音讨论 Brief 卡片落库（仅当前线程持久化展示，不进入模型上下文）
    case 'thread:appendVoiceBrief': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const brief = payload.brief as DesignBrief | undefined;
      if (!threadId || !brief) {
        return { ok: false, error: 'invalid-voice-brief-payload' };
      }
      return appendVoiceBriefMessage(threadId, brief);
    }
    // info 移除语音讨论 Brief 卡片消息（同步删除 JSONL entry，防重启复活）
    case 'thread:removeVoiceBrief': {
      const payload = (argAt(args, 0) ?? {}) as Record<string, unknown>;
      const threadId = asString(payload.threadId);
      const messageId = asString(payload.messageId);
      if (!threadId || !messageId) {
        return { ok: false, error: 'invalid-voice-brief-payload' };
      }
      return removeVoiceBriefMessage(threadId, messageId);
    }
    default:
      // info 未知 action 不崩溃：忽略并保留可观测日志，返回可区分错误
      aiLogger.debug(`[ideChat] 忽略未知 RPC action: ${action}`);
      return { ok: false, error: `unknown-ide-chat-action: ${action}` };
  }
}
