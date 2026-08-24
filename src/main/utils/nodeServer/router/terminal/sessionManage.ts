// info 终端会话管理 REST 路由映射（复用 remoteTerminalManager，支持外部 API 调用测试）
import { NodeIPCServerUrl } from '../../consts/router';
import {
  terminalSessionCreateHandler,
  terminalSessionListHandler,
  terminalSessionReadHandler,
  terminalSessionWriteHandler,
  terminalSessionDestroyHandler,
  terminalCodeCliBuildOrderHandler,
} from '../../server/terminal/sessionManage';

export default {
  [NodeIPCServerUrl.TerminalSessionCreate]: terminalSessionCreateHandler,
  [NodeIPCServerUrl.TerminalSessionList]: terminalSessionListHandler,
  [NodeIPCServerUrl.TerminalSessionRead]: terminalSessionReadHandler,
  [NodeIPCServerUrl.TerminalSessionWrite]: terminalSessionWriteHandler,
  [NodeIPCServerUrl.TerminalSessionDestroy]: terminalSessionDestroyHandler,
  [NodeIPCServerUrl.TerminalCodeCliBuildOrder]: terminalCodeCliBuildOrderHandler,
};
