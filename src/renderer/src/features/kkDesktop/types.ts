import type { AIKKRecordingSessionSnapshot } from '../../../../main/utils/aiKK';
import type { ModelInfo } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';
import type { ToneType, MoodType } from '../wallpaper/components/kk/types/types';

export type { ToneType, MoodType };
export type { ModelInfo };

/** KK 桌面消息角色 */
export type KKDesktopMessageRole = 'user' | 'assistant' | 'system';

/** KK 桌面消息 */
export interface KKDesktopMessage {
  /** 消息 ID */
  id: string;
  /** 消息角色 */
  role: KKDesktopMessageRole;
  /** 消息内容 */
  content: string;
  /** 发送者名称 */
  sender?: string;
  /** 情绪 */
  emotion?: string;
}

/** KK 消息事件 */
export interface KKDesktopMessageEvent {
  /** 消息类型 */
  type: 'user-message' | 'agent-response' | 'system-message';
  /** 消息内容 */
  payload: {
    /** 文本内容 */
    content: string;
    /** 发送者 */
    sender?: string;
    /** 情绪 */
    emotion?: string;
    /** 请求 ID */
    requestId?: string;
  };
}

/** KK 状态事件 */
export interface KKDesktopStatusEvent {
  /** 状态 */
  status: string;
  /** 状态说明 */
  description?: string;
}

/** KK 心情事件 */
export interface KKDesktopMoodEvent {
  /** 心情 */
  mood: string;
  /** 持续时间 */
  duration?: number;
}

/** KK 模型变更事件 */
export interface KKDesktopModelChangedEvent {
  /** 新模型信息 */
  model: ModelInfo;
}

/** KK 录音会话事件 */
export interface KKDesktopRecordingSessionEvent {
  /** 录音会话 */
  session: AIKKRecordingSessionSnapshot;
}

/** KK 语音输入状态 */
export type KKVoiceInputStatus =
  | 'idle'
  | 'occupied'
  | 'acquiring'
  | 'recording'
  | 'stopping'
  | 'transcribing'
  | 'failed';

/** KK 语音输入控制 */
export interface KKVoiceInputControl {
  /** 语音状态 */
  status: KKVoiceInputStatus;
  /** 状态文字 */
  statusText: string;
  /** 是否禁用 */
  disabled: boolean;
  /** 是否正在录音 */
  recording: boolean;
  /** 切换录音 */
  onToggle: () => void;
}

/** KK 语音输入 Hook 参数 */
export interface UseKKVoiceInputOptions {
  /** 聊天思考中 */
  thinking: boolean;
  /** 录音是否被其他 owner 占用 */
  occupiedByOther: boolean;
  /** 占用提示 */
  occupiedText: string;
  /** 发送转写文字 */
  onSendText: (text: string) => Promise<void>;
  /** 状态文字变更 */
  onStatusTextChange: (text: string) => void;
}

/** KKDesktop 工具栏按钮类型 */
export type KKToolbarButtonType = 'chat' | 'voiceInput' | 'voice' | 'screenshot' | 'model';
