/** aiKK 语音系统类型定义 */

/** TTS 引擎类型 */
export type TTSEngineType = 'minimax' | 'edge';

/** MiniMax TTS 配置 */
export interface MiniMaxVoiceConfig {
  /** API Key（加密存储） */
  apiKey: string;
  /** 模型名称 */
  model: string;
  /** 音色 ID */
  voiceId: string;
  /** 语速 (0.5~2.0) */
  speed: number;
  /** 音量 (0~10) */
  vol: number;
  /** 默认情绪 */
  emotion: string;
}

/** Edge TTS 配置 */
export interface EdgeVoiceConfig {
  /** 语音名称 */
  voice: string;
  /** 语速 */
  rate: string;
}

/** 语音配置接口 */
export interface AIKKVoiceConfig {
  /** 语音是否启用 */
  enabled: boolean;
  /** TTS 引擎类型 */
  engine: TTSEngineType;
  /** MiniMax 配置 */
  minimax: MiniMaxVoiceConfig;
  /** Edge TTS 配置 */
  edge: EdgeVoiceConfig;
}

/** 语音播报请求参数 */
export interface VoiceSpeakRequest {
  /** 要播报的文本 */
  text: string;
  /** 情绪（可选，覆盖自动检测） */
  emotion?: string;
  /** 优先级 */
  priority?: 'high' | 'normal' | 'low';
}

/** 语音播报响应 */
export interface VoiceSpeakResponse {
  /** 是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
}

/** 语音开关请求 */
export interface VoiceToggleRequest {
  /** 是否启用 */
  enabled: boolean;
}

/** 引擎切换请求 */
export interface VoiceEngineSetRequest {
  /** 引擎类型 */
  engine: TTSEngineType;
}

/** Python 环境检查结果 */
export interface PythonCheckResult {
  /** 是否可用 */
  available: boolean;
  /** 命令路径 */
  command: string;
  /** 版本号 */
  version: string;
  /** 错误信息 */
  error?: string;
}

/** Edge TTS 检查结果 */
export interface EdgeTTSCheckResult {
  /** 是否可用 */
  available: boolean;
  /** 错误信息 */
  error?: string;
}

/** MiniMax API 检查结果 */
export interface MiniMaxCheckResult {
  /** 是否可用 */
  available: boolean;
  /** 错误信息 */
  error?: string;
}

/** TTS 依赖检查结果 */
export interface TTSCheckResult {
  /** Python 环境 */
  python: PythonCheckResult;
  /** Edge TTS */
  edgeTTS: EdgeTTSCheckResult;
  /** MiniMax API */
  minimax: MiniMaxCheckResult;
  /** 推荐引擎 */
  recommended: TTSEngineType | 'none';
  /** 推荐原因 */
  recommendedReason: string;
}

/** 默认语音配置 */
export const DEFAULT_AIKK_VOICE_CONFIG: AIKKVoiceConfig = {
  enabled: true,
  engine: 'edge',
  minimax: {
    apiKey: '',
    model: 'speech-2.5-turbo-preview',
    voiceId: 'female-tianmei',
    speed: 1.1,
    vol: 3.0,
    emotion: 'happy',
  },
  edge: {
    voice: 'zh-CN-XiaoxiaoNeural',
    rate: '+0%',
  },
};

/** 语音缓存短语分类 */
export type VoiceCacheCategory = 'greeting' | 'status' | 'click_reply' | 'emotion' | 'farewell';

/** 语音缓存短语定义 */
export interface VoiceCachePhrase {
  /** 短语唯一标识 */
  id: string;
  /** 短语文本 */
  text: string;
  /** 短语分类 */
  category: VoiceCacheCategory;
  /** 默认情绪 */
  emotion: string;
}

/** 语音缓存条目 */
export interface VoiceCacheEntry {
  /** 短语 ID */
  phraseId: string;
  /** 短语文本 */
  text: string;
  /** 缓存音频文件路径 */
  filePath: string;
  /** 生成时使用的引擎 */
  engine: TTSEngineType;
  /** 缓存生成时间戳 */
  createdAt: number;
  /** 文件大小（字节） */
  fileSize: number;
}

/** 语音缓存生成请求 */
export interface VoiceCacheGenerateRequest {
  /** 是否强制重新生成（覆盖已有缓存） */
  force?: boolean;
}

/** 语音缓存生成响应 */
export interface VoiceCacheGenerateResponse {
  /** 是否成功 */
  success: boolean;
  /** 生成的缓存数量 */
  generatedCount: number;
  /** 跳过的缓存数量（已存在） */
  skippedCount: number;
  /** 失败的缓存数量 */
  failedCount: number;
  /** 错误信息 */
  error?: string;
}

/** 语音缓存列表响应 */
export interface VoiceCacheListResponse {
  /** 缓存条目列表 */
  entries: VoiceCacheEntry[];
  /** 总缓存数量 */
  total: number;
  /** 缓存总大小（字节） */
  totalSize: number;
}

/** 语音缓存清理响应 */
export interface VoiceCacheClearResponse {
  /** 是否成功 */
  success: boolean;
  /** 清理的文件数量 */
  clearedCount: number;
}

/** KK 常用语音短语预设列表 */
export const KK_VOICE_PHRASES: VoiceCachePhrase[] = [
  /* 问候语 */
  { id: 'greeting_1', text: '你好呀', category: 'greeting', emotion: 'happy' },
  { id: 'greeting_2', text: '欢迎回来', category: 'greeting', emotion: 'happy' },
  { id: 'greeting_3', text: '嗨，好久不见', category: 'greeting', emotion: 'happy' },
  { id: 'greeting_4', text: '早上好', category: 'greeting', emotion: 'calm' },
  { id: 'greeting_5', text: '下午好', category: 'greeting', emotion: 'calm' },
  { id: 'greeting_6', text: '晚上好', category: 'greeting', emotion: 'calm' },
  { id: 'greeting_7', text: '晚安', category: 'greeting', emotion: 'calm' },
  /* 状态提示 */
  { id: 'status_1', text: '正在思考中', category: 'status', emotion: 'calm' },
  { id: 'status_2', text: '连接成功', category: 'status', emotion: 'happy' },
  { id: 'status_3', text: '连接断开了', category: 'status', emotion: 'sad' },
  { id: 'status_4', text: '正在重新连接', category: 'status', emotion: 'calm' },
  { id: 'status_5', text: '已恢复连接', category: 'status', emotion: 'happy' },
  /* 点击回复 */
  { id: 'click_1', text: '我咻的一声就来了', category: 'click_reply', emotion: 'happy' },
  { id: 'click_2', text: '在呢在呢', category: 'click_reply', emotion: 'happy' },
  { id: 'click_3', text: '嘿嘿，你叫我呀', category: 'click_reply', emotion: 'happy' },
  { id: 'click_4', text: '来啦来啦', category: 'click_reply', emotion: 'happy' },
  { id: 'click_5', text: '有什么吩咐吗', category: 'click_reply', emotion: 'calm' },
  { id: 'click_6', text: '主人找我', category: 'click_reply', emotion: 'happy' },
  { id: 'click_7', text: '到', category: 'click_reply', emotion: 'calm' },
  { id: 'click_8', text: '嗯？怎么了', category: 'click_reply', emotion: 'surprised' },
  /* 情绪表达 */
  { id: 'emotion_1', text: '太开心了', category: 'emotion', emotion: 'happy' },
  { id: 'emotion_2', text: '好难过', category: 'emotion', emotion: 'sad' },
  { id: 'emotion_3', text: '生气了哦', category: 'emotion', emotion: 'angry' },
  { id: 'emotion_4', text: '好惊讶', category: 'emotion', emotion: 'surprised' },
  { id: 'emotion_5', text: '有点害怕', category: 'emotion', emotion: 'fearful' },
  /* 告别语 */
  { id: 'farewell_1', text: '再见啦', category: 'farewell', emotion: 'calm' },
  { id: 'farewell_2', text: '下次见', category: 'farewell', emotion: 'happy' },
  { id: 'farewell_3', text: '我会想你的', category: 'farewell', emotion: 'sad' },
];
