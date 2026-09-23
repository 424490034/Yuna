import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import AgentBehaviorFunc from '../../server/agentBehavior/behavior';

export default {
  [PublicNodeIPCServerUrl.AgentBehavior]: AgentBehaviorFunc,
};
