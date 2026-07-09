import Store from 'electron-store';
import type { AIKKRecordingSessionSnapshot } from '../types/recording';

interface AIKKRecordingSessionStoreSchema {
  /** 录音会话快照 */
  session: AIKKRecordingSessionSnapshot;
}

const DEFAULT_RECORDING_SESSION: AIKKRecordingSessionSnapshot = {
  active: false,
  occupied: false,
  owner: null,
  sourceKind: null,
  startedAt: null,
  updatedAt: null,
  expiresAt: null,
  releaseReason: null,
  lastError: null,
};

export class AIKKRecordingSessionStore {
  /** 单例实例 */
  private static instance: AIKKRecordingSessionStore;
  /** electron-store 实例 */
  private store: Store<AIKKRecordingSessionStoreSchema>;

  private constructor() {
    this.store = new Store<AIKKRecordingSessionStoreSchema>({
      name: 'aikk-recording-session',
      defaults: {
        session: DEFAULT_RECORDING_SESSION,
      },
    });
  }

  /** 获取单例实例 */
  static getInstance(): AIKKRecordingSessionStore {
    if (!AIKKRecordingSessionStore.instance) {
      AIKKRecordingSessionStore.instance = new AIKKRecordingSessionStore();
    }
    return AIKKRecordingSessionStore.instance;
  }

  /** 获取录音会话快照 */
  getSnapshot(): AIKKRecordingSessionSnapshot {
    return this.store.get('session', DEFAULT_RECORDING_SESSION);
  }

  /** 保存录音会话快照 */
  setSnapshot(snapshot: AIKKRecordingSessionSnapshot): AIKKRecordingSessionSnapshot {
    this.store.set('session', snapshot);
    return snapshot;
  }

  /** 重置录音会话快照 */
  resetSnapshot(): AIKKRecordingSessionSnapshot {
    this.store.set('session', DEFAULT_RECORDING_SESSION);
    return DEFAULT_RECORDING_SESSION;
  }
}
