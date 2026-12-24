/** 语音接口（nodeServer POST 通道）：朗读 + 语音输入（端点检测 / 转写） */

import type {
  SttEndpointEvent,
  SttEndpointRequest,
  SttEndpointResponse,
} from '../vendor/shared/ide/sttEndpoint';
import type {
  SttPreviewRequest,
  SttPreviewResponse,
} from '../vendor/shared/ide/sttPreview';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';

/** 朗读接口响应 */
export interface VoiceRpcResponse {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** TTS 缓存状态响应 */
export interface TtsCacheStatsResponse {
  /** 查询/清理是否成功 */
  ok: boolean;
  /** 缓存开关 */
  enabled: boolean;
  /** 已占用字节数 */
  usedBytes: number;
  /** 容量上限字节数 */
  limitBytes: number;
  /** 缓存文件数 */
  fileCount: number;
  /** 失败原因 */
  error?: string;
}

/** 朗读请求体 */
export interface VoiceSpeakBody {
  /** 待朗读文本 */
  text: string;
}

/** 转写请求体（audioBase64 不含 data: 前缀） */
export interface SttTranscribeBody {
  /** 音频 base64 数据 */
  audioBase64: string;
  /** 音频文件名（决定临时文件扩展名） */
  audioFileName: string;
  /** ISO-639-1 语言码；自动检测时不传 */
  language?: string;
}

/** 转写响应体 */
export interface SttTranscribeResponse {
  /** 转写文本 */
  text: string;
}

/** 本地语音合成模型状态查询体 */
export interface LocalTtsStatusBody {
  /** 模型种类固定为 tts */
  kind: 'tts';
  /** 模型标识 */
  modelId: string;
}

/** 本地语音合成模型状态响应 */
export interface LocalTtsStatusResponse {
  /** 下载/就绪状态 */
  status: string;
  /** 下载进度 */
  progress?: number;
}

/** 查询本地语音合成模型状态 */
export const useLocalTtsStatus = () =>
  useRequest<LocalTtsStatusResponse, LocalTtsStatusBody>(
    {
      url: NodeIPCServerUrl.LocalModelStatus,
      method: 'post',
    },
    { manual: true },
  );

export type {
  SttEndpointEvent,
  SttEndpointRequest,
  SttEndpointResponse,
  SttPreviewRequest,
  SttPreviewResponse,
};

/** 朗读文本（手动触发，不等待播放完成） */
export const useSpeakVoice = () =>
  useRequest<VoiceRpcResponse, VoiceSpeakBody>(
    {
      url: NodeIPCServerUrl.IdeVoiceSpeak,
      method: 'post',
    },
    { manual: true },
  );

/** 停止朗读并清空队列 */
export const useStopVoice = () =>
  useRequest<VoiceRpcResponse>(
    {
      url: NodeIPCServerUrl.IdeVoiceStop,
      method: 'post',
    },
    { manual: true },
  );

/** 避让请求体（缺省使用设置中的避让音量） */
export interface VoiceDuckBody {
  /** 目标增益（0-1） */
  gain?: number;
}

/** 避让当前朗读（降低播放增益，不重播当前段） */
export const useDuckVoice = () =>
  useRequest<VoiceRpcResponse, VoiceDuckBody>(
    {
      url: NodeIPCServerUrl.IdeVoiceDuck,
      method: 'post',
    },
    { manual: true },
  );

/** 恢复当前朗读增益 */
export const useUnduckVoice = () =>
  useRequest<VoiceRpcResponse>(
    {
      url: NodeIPCServerUrl.IdeVoiceUnduck,
      method: 'post',
    },
    { manual: true },
  );

/** STT 端点检测会话（逐帧能量 → 语音段边界） */
export const useSttEndpoint = () =>
  useRequest<SttEndpointResponse, SttEndpointRequest>(
    {
      url: NodeIPCServerUrl.AIAudioSTTEndpoint,
      method: 'post',
    },
    { manual: true },
  );

/** 查询 TTS 缓存占用 */
export const useTtsCacheStats = () =>
  useRequest<TtsCacheStatsResponse>(
    {
      url: NodeIPCServerUrl.IdeVoiceCacheStats,
      method: 'post',
    },
    { manual: true },
  );

/** 清理 TTS 缓存 */
export const useClearTtsCache = () =>
  useRequest<TtsCacheStatsResponse>(
    {
      url: NodeIPCServerUrl.IdeVoiceCacheClear,
      method: 'post',
    },
    { manual: true },
  );

/** 语音转写 */
export const useSttTranscribe = () =>
  useRequest<SttTranscribeResponse, SttTranscribeBody>(
    {
      url: NodeIPCServerUrl.AIAudioSTT,
      method: 'post',
    },
    { manual: true },
  );

/** 录音期间的本地预览转写（服务端慢预览节流） */
export const useSttPreview = () =>
  useRequest<SttPreviewResponse, SttPreviewRequest>(
    {
      url: NodeIPCServerUrl.AIAudioSTTPreview,
      method: 'post',
    },
    { manual: true },
  );
