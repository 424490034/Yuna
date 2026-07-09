/**
 * OpenClaw Main 进程模块导出
 */

export {
  createMainWindowFocusState,
  requestSecondInstanceFocus,
  consumeMainWindowReady,
  clearPendingSecondInstanceFocus,
  type MainWindowFocusState,
  type SecondInstanceFocusRequest,
  type MainWindowReadyAction,
} from './main-window-focus';

export {
  createSignalQuitHandler,
  type SignalQuitHandlerHooks,
} from './signal-quit';

export {
  buildNonOAuthAgentProviderUpdate,
  getModelIdFromRef,
  type AgentProviderUpdatePayload,
} from './provider-model-sync';
