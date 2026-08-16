// info 编码 CLI 配置管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  getConfigHandler,
  saveConfigHandler,
  installToolHandler,
  removeToolHandler,
  upgradeToolHandler,
  getAvailableTerminalsHandler,
  launchToolHandler,
  resolveProviderHandler,
  writeConfigFilesHandler,
  readConfigFilesHandler,
  clearConfigHandler,
  checkVersionHandler,
  getLatestVersionHandler,
  getConnectionHandler,
  checkClaudeLoginHandler,
} from '../../server/ai/codeCli';

export default {
  [NodeIPCServerUrl.CodeCliGetConfig]: getConfigHandler,
  [NodeIPCServerUrl.CodeCliSaveConfig]: saveConfigHandler,
  [NodeIPCServerUrl.CodeCliInstallTool]: installToolHandler,
  [NodeIPCServerUrl.CodeCliRemoveTool]: removeToolHandler,
  [NodeIPCServerUrl.CodeCliUpgradeTool]: upgradeToolHandler,
  [NodeIPCServerUrl.CodeCliGetAvailableTerminals]: getAvailableTerminalsHandler,
  [NodeIPCServerUrl.CodeCliLaunchTool]: launchToolHandler,
  [NodeIPCServerUrl.CodeCliResolveProvider]: resolveProviderHandler,
  [NodeIPCServerUrl.CodeCliWriteConfigFiles]: writeConfigFilesHandler,
  [NodeIPCServerUrl.CodeCliReadConfigFiles]: readConfigFilesHandler,
  [NodeIPCServerUrl.CodeCliClearConfig]: clearConfigHandler,
  [NodeIPCServerUrl.CodeCliCheckVersion]: checkVersionHandler,
  [NodeIPCServerUrl.CodeCliGetLatestVersion]: getLatestVersionHandler,
  [NodeIPCServerUrl.CodeCliGetConnection]: getConnectionHandler,
  [NodeIPCServerUrl.CodeCliCheckClaudeLogin]: checkClaudeLoginHandler,
};
