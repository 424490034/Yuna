import { NodeIPCServerUrl } from '../../consts/router';
import TerminalAIChatFunc from '../../server/terminal/ai/chat';
// info 会话管理使用通用 sessions API（通过 featureType 分发），终端 AI 的 featureType = 'terminal'

export default {
  [NodeIPCServerUrl.TerminalAIChat]: TerminalAIChatFunc,
};
