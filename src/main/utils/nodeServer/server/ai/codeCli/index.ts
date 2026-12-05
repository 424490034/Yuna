// info 编码 CLI 后端 handler 汇聚入口（保持 server/ai/codeCli 导出面兼容）

export {
  getConfigHandler,
  getConfigsLiteHandler,
  saveConfigHandler,
  installToolHandler,
  upgradeToolHandler,
  removeToolHandler,
  checkVersionHandler,
  getLatestVersionHandler,
  getAvailableTerminalsHandler,
  resolveProviderHandler,
} from './handlers';
export { launchToolHandler } from './launch';
export { writeConfigFilesHandler } from './writeConfig';
export type { WriteConfigInput } from './writeConfig';
export { readConfigFilesHandler, clearConfigHandler } from './configReadClear';
export { getConnectionHandler } from './getConnection';
export { checkClaudeLoginHandler, diagnoseHandler } from './handlers';
export {
  startDeepSeekHarnessHandler,
  stopDeepSeekHarnessHandler,
  getDeepSeekHarnessStatusHandler,
  getDeepSeekHarnessInventoryHandler,
} from './deepSeekHarness';
export {
  startHermesDashboardHandler,
  stopHermesDashboardHandler,
  getHermesDashboardStatusHandler,
} from './hermesDashboard';
export {
  acpStartSessionHandler,
  acpPromptHandler,
  acpStopHandler,
  acpPermissionConfirmHandler,
  acpElicitationHandler,
  acpPermissionListHandler,
  acpConfigSetHandler,
  acpQueueManageHandler,
  acpWakeHandler,
  acpRestartHandler,
  acpAuthenticateHandler,
  acpForkHandler,
  acpListHandler,
  acpExtHandler,
  acpCloseHandler,
  acpDeleteSessionHandler,
  acpSetEnabledHandler,
  acpAdapterStatusHandler,
  acpAdapterInstallHandler,
  acpStateHandler,
  acpDisposeHandler,
  acpHandshakeCatalogHandler,
  setAcpEventPublisher,
} from '../codeCliAcp';
