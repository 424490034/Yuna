/**
 * STT 预览跨进程契约
 *
 * 录音期间把累计音频送本地转写，仅用于输入区即时预览；预览不可用时不影响最终转写。
 */

/** 预览结果状态 */
export type SttPreviewStatus =
  | 'ok'
  | 'throttled'
  | 'unavailable'
  | 'failed';

/** 预览请求 */
export interface SttPreviewRequest {
  /** 录音会话 id（与端点检测会话共用） */
  sessionId: string;
  /** 累计音频 base64（不含 data: 前缀） */
  audioBase64: string;
  /** 音频文件名（决定临时文件扩展名） */
  audioFileName?: string;
  /** ISO-639-1 语言码；自动检测时不传 */
  language?: string;
}

/** 预览响应 */
export interface SttPreviewResponse {
  /** 是否成功受理 */
  ok: boolean;
  /** 结果状态 */
  status: SttPreviewStatus;
  /** 预览文本（不可用时为空串） */
  text: string;
  /** 失败细节 */
  error?: string;
}
