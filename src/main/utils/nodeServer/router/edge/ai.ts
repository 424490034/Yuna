import { NodeIPCServerUrl } from '../../consts/router';
import EdgeAIIntentFunc from '../../server/edge/ai/intent';
import EdgeAIBookmarkMetaFunc from '../../server/edge/ai/bookmarkMeta';

// info Edge 非聊天 AI 路由：仅保留意图识别与书签元数据生成
// info 旧对话/会话/消息/技能/流诊断路由已随 G2 旧 Edge 流执行链删除
export default {
  [NodeIPCServerUrl.EdgeAIIntent]: EdgeAIIntentFunc,
  [NodeIPCServerUrl.EdgeAIBookmarkMeta]: EdgeAIBookmarkMetaFunc,
};
