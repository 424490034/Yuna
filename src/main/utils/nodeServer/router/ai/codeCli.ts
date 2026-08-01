// info 编码 CLI 配置管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  getConfigHandler,
  saveConfigHandler,
  installToolHandler,
  removeToolHandler,
  getAvailableTerminalsHandler,
  launchToolHandler,
  resolveProviderHandler,
  writeConfigFilesHandler,
  checkVersionHandler,
} from '../../server/ai/codeCli';

export default {
  [NodeIPCServerUrl.CodeCliGetConfig]: getConfigHandler,
  [NodeIPCServerUrl.CodeCliSaveConfig]: saveConfigHandler,
  [NodeIPCServerUrl.CodeCliInstallTool]: installToolHandler,
  [NodeIPCServerUrl.CodeCliRemoveTool]: removeToolHandler,
  [NodeIPCServerUrl.CodeCliGetAvailableTerminals]: getAvailableTerminalsHandler,
  [NodeIPCServerUrl.CodeCliLaunchTool]: launchToolHandler,
  [NodeIPCServerUrl.CodeCliResolveProvider]: resolveProviderHandler,
  [NodeIPCServerUrl.CodeCliWriteConfigFiles]: writeConfigFilesHandler,
  [NodeIPCServerUrl.CodeCliCheckVersion]: checkVersionHandler,
};