// Super Agent 模块管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  superAgentModuleClearHandler,
  superAgentModuleSelectHandler,
  superAgentModuleSnapshotHandler,
  superAgentModuleStartHandler,
} from '../../server/superAgentModule';

export default {
  [NodeIPCServerUrl.SuperAgentModuleSnapshot]: superAgentModuleSnapshotHandler,
  [NodeIPCServerUrl.SuperAgentModuleSelect]: superAgentModuleSelectHandler,
  [NodeIPCServerUrl.SuperAgentModuleClear]: superAgentModuleClearHandler,
  [NodeIPCServerUrl.SuperAgentModuleStart]: superAgentModuleStartHandler,
};
