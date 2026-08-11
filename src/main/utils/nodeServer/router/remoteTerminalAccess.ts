import { NodeIPCServerUrl } from '../consts/router';
import {
  remoteTerminalAccessGetConfig,
  remoteTerminalAccessUpdateConfig,
} from '../server/remoteTerminalAccess';

/** 远程终端访问配置路由映射 */
export const remoteTerminalAccessRouter = {
  [NodeIPCServerUrl.RemoteTerminalAccessQuery]: remoteTerminalAccessGetConfig,
  [NodeIPCServerUrl.RemoteTerminalAccessUpdate]: remoteTerminalAccessUpdateConfig,
};
