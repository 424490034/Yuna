// info 子智能体管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import SubagentListHandler from '../../server/ai/subagent/list';
import SubagentCreateHandler from '../../server/ai/subagent/create';
import SubagentUpdateHandler from '../../server/ai/subagent/update';
import SubagentDeleteHandler from '../../server/ai/subagent/delete';
import SubagentToggleBuiltinHandler from '../../server/ai/subagent/toggleBuiltin';
import SubagentGenerateHandler from '../../server/ai/subagent/generate';
import SubagentAvailableToolsHandler from '../../server/ai/subagent/availableTools';
import SubagentStreamEventsHandler from '../../server/ai/subagent/streamEvents';
import SubagentUpdateBuiltinHandler from '../../server/ai/subagent/updateBuiltin';

export default {
  [NodeIPCServerUrl.SubagentList]: SubagentListHandler,
  [NodeIPCServerUrl.SubagentCreate]: SubagentCreateHandler,
  [NodeIPCServerUrl.SubagentUpdate]: SubagentUpdateHandler,
  [NodeIPCServerUrl.SubagentDelete]: SubagentDeleteHandler,
  [NodeIPCServerUrl.SubagentToggleBuiltin]: SubagentToggleBuiltinHandler,
  [NodeIPCServerUrl.SubagentGenerate]: SubagentGenerateHandler,
  [NodeIPCServerUrl.SubagentAvailableTools]: SubagentAvailableToolsHandler,
  [NodeIPCServerUrl.SubagentStreamEvents]: SubagentStreamEventsHandler,
  [NodeIPCServerUrl.SubagentUpdateBuiltin]: SubagentUpdateBuiltinHandler,
};
