export type AIKKRecordingOwner =
  | 'kk-voice-input'
  | 'recording-popup'
  | 'recorder-full';

export type AIKKRecordingSourceKind = 'microphone' | 'system-audio' | 'mixed';

export type AIKKRecordingReleaseReason =
  | 'manual'
  | 'permission-denied'
  | 'stt-failed'
  | 'unmount'
  | 'timeout'
  | 'owner-mismatch'
  | null;

export interface AIKKRecordingSessionSnapshot {
  /** 是否存在活跃录音会话 */
  active: boolean;
  /** 是否被任一 owner 占用 */
  occupied: boolean;
  /** 当前录音会话 owner */
  owner: AIKKRecordingOwner | null;
  /** 当前录音音频来源 */
  sourceKind: AIKKRecordingSourceKind | null;
  /** 会话开始时间 */
  startedAt: number | null;
  /** 最近更新时间 */
  updatedAt: number | null;
  /** 过期时间 */
  expiresAt: number | null;
  /** 最近释放原因 */
  releaseReason: AIKKRecordingReleaseReason;
  /** 最近错误 */
  lastError: string | null;
}

export interface AIKKRecordingSessionAcquireRequest {
  /** 申请录音的 owner */
  owner: AIKKRecordingOwner;
  /** 录音音频来源 */
  sourceKind: AIKKRecordingSourceKind;
  /** 会话 TTL 毫秒 */
  ttlMs?: number;
}

export interface AIKKRecordingSessionReleaseRequest {
  /** 释放录音的 owner */
  owner: AIKKRecordingOwner;
  /** 释放原因 */
  reason?: AIKKRecordingReleaseReason;
}

export interface AIKKRecordingSessionRenewRequest {
  /** 续期录音的 owner */
  owner: AIKKRecordingOwner;
  /** 会话 TTL 毫秒 */
  ttlMs?: number;
}
