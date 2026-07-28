import { NodeIPCServerUrl } from '../../consts/router';
import AppAIChatFunc from '../../server/app/ai/chat';
import AppAITranslateFunc from '../../server/app/ai/translate';

// info App 通用助手 AI 路由
// info 会话管理使用通用 sessions API（通过 featureType 分发），app 的 featureType = 'app'
export default {
  [NodeIPCServerUrl.AppAIChat]: AppAIChatFunc,
  [NodeIPCServerUrl.AppAITranslate]: AppAITranslateFunc,
};