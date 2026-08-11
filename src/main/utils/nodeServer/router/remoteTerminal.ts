import { NodeIPCServerUrl } from '../consts/router';
import {
  remoteTerminalSessionCreate,
  remoteTerminalSessionAttach,
  remoteTerminalSessionDetach,
  remoteTerminalSessionWrite,
  remoteTerminalSessionResize,
  remoteTerminalSessionClose,
} from '../server/remoteTerminal';

/** 远程终端 socket 事件路由映射 */
export const remoteTerminalRouter = {
  [NodeIPCServerUrl.RemoteTerminalSessionCreate]: remoteTerminalSessionCreate,
  [NodeIPCServerUrl.RemoteTerminalSessionAttach]: remoteTerminalSessionAttach,
  [NodeIPCServerUrl.RemoteTerminalSessionDetach]: remoteTerminalSessionDetach,
  [NodeIPCServerUrl.RemoteTerminalSessionWrite]: remoteTerminalSessionWrite,
  [NodeIPCServerUrl.RemoteTerminalSessionResize]: remoteTerminalSessionResize,
  [NodeIPCServerUrl.RemoteTerminalSessionClose]: remoteTerminalSessionClose,
};
