// info 主 Agent 列表路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import FeatureAgentListHandler from '../../server/ai/featureAgent/list';

export default {
  [NodeIPCServerUrl.FeatureAgentList]: FeatureAgentListHandler,
};