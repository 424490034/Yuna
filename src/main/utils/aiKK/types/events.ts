import type { AIKKRecordingSessionSnapshot } from './recording';

export type AIKKEventChannel =
  | 'aikk-message'
  | 'aikk-status-change'
  | 'aikk-mood-change'
  | 'aikk-model-changed'
  | 'aikk-diagnostic-updated'
  | 'aikk-desktop-command'
  | 'aikk-recording-session-change';

export interface AIKKStatusChangePayload {
  /** 当前状态 */
  status: string;
  /** 状态说明 */
  description?: string;
}

export interface AIKKRecordingSessionChangePayload {
  /** 录音会话快照 */
  session: AIKKRecordingSessionSnapshot;
}

export type AIKKEventPayload =
  | Record<string, unknown>
  | AIKKStatusChangePayload
  | AIKKRecordingSessionChangePayload;
