// info 语音讨论路由映射（session 指令 / audio 语音上行 / events SSE / voiceTest 连通性测试）
// info session 与 events 为本任务骨架实现；audio 与 voiceTest 占位，由会话核心任务接通
import { NodeIPCServerUrl } from '../../consts/router';
import discussionSessionHandler from '../../server/ai/discussion/session';
import discussionEventsHandler from '../../server/ai/discussion/events';

/** 占位 handler：抛错等待会话核心任务接入（防误用，nodeServer 统一错误包装） */
function notImplemented(endpoint: string): () => never {
  return () => {
    throw new Error(`${endpoint} 尚未实装`);
  };
}

export const discussionRouter = {
  [NodeIPCServerUrl.AiDiscussionSession]: discussionSessionHandler,
  // info 语音上行端点占位（ASR 音频帧上传由会话核心任务接入）
  [NodeIPCServerUrl.AiDiscussionAudio]: notImplemented('ai/discussion/audio'),
  [NodeIPCServerUrl.AiDiscussionEvents]: discussionEventsHandler,
  // info 连通性测试端点占位（设置页测试连接由会话核心任务接入）
  [NodeIPCServerUrl.AiDiscussionVoiceTest]: notImplemented('ai/discussion/voiceTest'),
};
