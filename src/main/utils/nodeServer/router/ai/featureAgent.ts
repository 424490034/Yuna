// info 主 Agent 列表路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import FeatureAgentListHandler from '../../server/ai/featureAgent/list';
import FeatureAgentUpdateConfigHandler from '../../server/ai/featureAgent/updateConfig';
import FeatureAgentGetConfigHandler from '../../server/ai/featureAgent/getConfig';

export default {
  [NodeIPCServerUrl.FeatureAgentList]: FeatureAgentListHandler,
  [NodeIPCServerUrl.FeatureAgentUpdateConfig]: FeatureAgentUpdateConfigHandler,
  [NodeIPCServerUrl.FeatureAgentGetConfig]: FeatureAgentGetConfigHandler,
};