// info Agent Session 会话管理路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  prewarmAgentSession,
  closeAgentSessionWarm,
} from '../../server/ai/agentSession';

export default {
  [NodeIPCServerUrl.AIAgentSessionPrewarm]: prewarmAgentSession,
  [NodeIPCServerUrl.AIAgentSessionCloseWarm]: closeAgentSessionWarm,
};