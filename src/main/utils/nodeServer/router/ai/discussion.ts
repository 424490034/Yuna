// info 语音讨论路由映射（session 指令 / audio 语音上行 / events SSE / voiceTest 连通性测试）
// info 四端点均已实装：session/audio/voiceTest 转发会话核心与引擎适配层，events 走事件总线
import { NodeIPCServerUrl } from '../../consts/router';
import discussionSessionHandler from '../../server/ai/discussion/session';
import discussionAudioHandler from '../../server/ai/discussion/audio';
import discussionEventsHandler from '../../server/ai/discussion/events';
import discussionVoiceTestHandler from '../../server/ai/discussion/voiceTest';

export const discussionRouter = {
  [NodeIPCServerUrl.AiDiscussionSession]: discussionSessionHandler,
  [NodeIPCServerUrl.AiDiscussionAudio]: discussionAudioHandler,
  [NodeIPCServerUrl.AiDiscussionEvents]: discussionEventsHandler,
  [NodeIPCServerUrl.AiDiscussionVoiceTest]: discussionVoiceTestHandler,
};
