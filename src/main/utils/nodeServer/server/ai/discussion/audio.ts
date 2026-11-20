// info 语音讨论音频上行端点（/ai/discussion/audio，POST）：stt 异步即忘 / vad 打断裁决 / mute 静音便捷转发
import type { LogicFuncProps } from '../../../router';
import { discussionSessionCore } from './discussionSessionCore';

/** 音频上行请求 */
export interface DiscussionAudioRequest {
  /** 上行类型：stt 音频段转写 / vad 能量帧 / mute 静音开关 */
  type: 'stt' | 'vad' | 'mute';
  /** 会话 id */
  sessionId?: string;
  /** 段 id（stt 必填） */
  segmentId?: string;
  /** 音频 base64（stt 必填） */
  audioBase64?: string;
  /** 能量值（vad 必填） */
  level?: number;
  /** 时间戳（vad 必填） */
  ts?: number;
  /** 静音（mute 必填） */
  muted?: boolean;
  /** 渲染层最近一次转写文本（vad 可选，backchannel 让位裁决用） */
  lastText?: string;
  /** 该文本产生时间戳（vad 携带 lastText 时必带） */
  lastTextTs?: number;
}

/** 音频上行响应（stt/mute 仅 ok；vad 附打断是否触发） */
export interface DiscussionAudioResponse {
  /** 是否成功 */
  ok: true;
  /** 是否触发打断（仅 vad 上行返回） */
  interrupted?: boolean;
}

// info 音频上行请求 props（nodeServer POST handler 标准形状）
type DiscussionAudioProps = LogicFuncProps<DiscussionAudioResponse, DiscussionAudioRequest>;

/** 校验必填字符串参数：缺失即抛错（nodeServer 统一错误包装） */
function requireText(value: string | undefined, name: string): string {
  if (!value) {
    throw new Error(`缺少 ${name}`);
  }
  return value;
}

// info 音频上行 handler：按 type 三分发；stt 异步即忘不阻塞响应（结果经 SSE 推送）
async function discussionAudioHandler(
  requestData: DiscussionAudioProps,
): Promise<DiscussionAudioResponse> {
  const { type, sessionId, segmentId, audioBase64, level, ts, muted, lastText, lastTextTs } = requestData.requestBody.body;

  switch (type) {
    // info stt：参数同步校验后 void 即忘（转写+回合耗时长）；会话不存在等同步前置在核心内静默忽略
    case 'stt': {
      const id = requireText(sessionId, 'sessionId');
      const seg = requireText(segmentId, 'segmentId');
      const audio = requireText(audioBase64, 'audioBase64');
      void discussionSessionCore.handleSegment(id, seg, audio);
      return { ok: true };
    }

    // info vad：同步裁决并回是否打断（渲染层可即时反馈）；lastText 透传给 backchannel 让位裁决
    case 'vad': {
      const id = requireText(sessionId, 'sessionId');
      if (typeof level !== 'number' || typeof ts !== 'number') {
        throw new Error('缺少 level/ts');
      }
      const lastTextInfo = typeof lastText === 'string' && lastText.length > 0 && typeof lastTextTs === 'number'
        ? { lastText, lastTextTs }
        : undefined;
      return { ok: true, interrupted: discussionSessionCore.handleVadFrame(id, level, ts, lastTextInfo) };
    }

    // info mute：转发核心静音（与 session action 重复提供，渲染层便捷）
    case 'mute': {
      const id = requireText(sessionId, 'sessionId');
      if (typeof muted !== 'boolean') {
        throw new Error('缺少 muted');
      }
      discussionSessionCore.setMuted(id, muted);
      return { ok: true };
    }

    // info 未知类型统一抛错
    default:
      throw new Error(`未知音频上行类型: ${String(type)}`);
  }
}

export default discussionAudioHandler;
