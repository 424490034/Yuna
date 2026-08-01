// info 同步模块统一导出入口
// info 提供前后端协同同步的完整 API 表面

// info 类型与协议
export { SyncErrorCode, SyncOperationState } from './types';
export type {
  ApiResponse,
  ApiError,
  SyncOperationResult,
  BidirectionalSyncState,
  ValidationResult,
  ValidationError,
  BidirectionalSyncOptions,
  SyncOperationOptions,
  RequestId,
  RequestContext,
} from './types';

// info API 客户端
export { SyncApiClient, SyncApiError, useSyncApiClient } from './apiClient';
export type {
  SyncApiConfig,
  DraftSaveRequest,
  DraftSaveResponse,
  DraftLoadResponse,
  QuickPhraseCreateRequest,
  QuickPhraseUpdateRequest,
  QuickPhraseData,
  QuickPhraseListResponse,
  MessageEditRequest,
  MessageEditResponse,
  MessageForkRequest,
  MessageForkResponse,
  InputHistoryQueryRequest,
  InputHistoryEntry,
  InputHistoryQueryResponse,
  ToolbarConfigSaveRequest,
  ToolbarConfigLoadResponse,
  WebBrowserTabData,
  WebBrowserTabSaveRequest,
  WebBrowserTabListResponse,
  WebBrowserBookmarkData,
  WebBrowserBookmarkSaveRequest,
  WebBrowserBookmarkListResponse,
  WebBrowserHistoryEntryData,
  WebBrowserHistorySaveRequest,
  WebBrowserHistoryQueryRequest,
  WebBrowserHistoryQueryResponse,
  WebBrowserSettingsData,
  WebBrowserSettingsSaveRequest,
} from './apiClient';

// info 数据校验
export {
  draftSaveSchema,
  messageEditSchema,
  toolbarConfigSchema,
  quickPhraseSchema,
  inputHistorySchema,
  validateData,
  validateField,
  useValidatedSubmit,
} from './validation';

// info 状态管理 Hooks
export { useSyncOperation } from './useSyncOperation';
export { useBidirectionalSync } from './useBidirectionalSync';
export { useRetry } from './useRetry';
export type { RetryConfig } from './useRetry';
export { useOfflineQueue } from './useOfflineQueue';
export type { OfflineQueueEntry, OfflineQueueConfig } from './useOfflineQueue';

// info 领域同步 Hooks
export { useDraftSync } from './useDraftSync';
export type { DraftData } from './useDraftSync';
export { useQuickPhraseSync } from './useQuickPhraseSync';
export { useMessageEditSync } from './useMessageEditSync';
export { useInputHistorySync } from './useInputHistorySync';
export { useToolbarConfigSync } from './useToolbarConfigSync';
export { useWebBrowserSync } from './useWebBrowserSync';
export { useWebBrowserBookmarkSync } from './useWebBrowserBookmarkSync';
export { useWebBrowserHistorySync } from './useWebBrowserHistorySync';
export { useWebBrowserSettingsSync } from './useWebBrowserSettingsSync';

// info 事件总线
export { syncEventBus, SyncEventType } from './syncEventBus';
export type { SyncEventPayload, SyncEventListener } from './syncEventBus';

// info 冲突解决
export {
  SyncConflictResolver,
  ConflictResolveStrategy,
  useConflictResolver,
} from './SyncConflictResolver';
export type { SyncConflict, SyncConflictResolverProps } from './SyncConflictResolver';

// info 状态指示器
export { SyncStatusIndicator } from './SyncStatusIndicator';
export type { SyncStatusIndicatorProps } from './SyncStatusIndicator';

// info 加密
export { encryptionManager, useEncryption } from './encryption';
export type { EncryptionResult } from './encryption';

// info 统一编排器
export { useSyncOrchestrator } from './useSyncOrchestrator';
export type { SyncOrchestratorConfig } from './useSyncOrchestrator';